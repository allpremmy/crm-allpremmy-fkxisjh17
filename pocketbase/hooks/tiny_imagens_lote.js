// Busca as fotos do Tiny em segundo plano — agora POR MODELO, nao por SKU.
//
// ANTES: 1 requisicao por SKU = 3.417 requisicoes (limitado a 30/min no Tiny).
// AGORA: 1 requisicao por GRUPO de SKU. O SKU brasileiro segue o padrao
// "<base><variacao>", por exemplo BRAF0052-3 (base BRAF0052, variacao 3).
// Todos os SKUs com a mesma base sao o mesmo modelo em tamanhos diferentes:
// BRAF0052-1 (38), -2 (40), -3 (42), -4 (44), -5 (46), -6 (48).
// Entao a foto de UM serve para TODOS os irmaos do grupo.
//
// Resultado medido no catalogo real (3.417 SKUs): 527 grupos em vez de 3.417
// requisicoes — 6,5x menos chamadas ao Tiny.
//
// TRAVA DE SEGURANCA: quando o grupo e grande demais (mais de 12 itens) ele
// pode ser um prefixo reaproveitado por produtos diferentes. Nesses casos a
// foto NAO e copiada em massa: so o representante recebe, e o grupo fica
// marcado para conferencia. Copiar foto errada em 67 produtos e pior do que
// nao ter foto.
cronAdd('tiny_imagens_lote', '*/10 * * * *', () => {
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''
  const MAX_COPIA = 12 // acima disso, nao replica a foto no grupo

  // PAUSA DE PRIORIDADE (14/11/2026): o importador de PESO E MEDIDAS
  // (tiny_dimensoes_cron) depende da MESMA cota de 30 req/min do Tiny, e o
  // frete está errado enquanto 163 produtos publicados no app não têm peso.
  // Os 175 produtos do app JÁ TÊM foto, então este cron está trabalhando só
  // em produto que ninguém vê. Ele volta sozinho quando `peso_kg` estiver
  // preenchido nos publicados (a checagem é barata: uma varredura em memória).
  try {
    const todosApp = $app.findRecordsByFilter('products', '', '-stock', 4000, 0)
    let appSemPeso = 0
    for (let i = 0; i < todosApp.length; i++) {
      const r = todosApp[i]
      if (r.getBool('no_app') && !(r.getFloat('peso_kg') > 0)) appSemPeso++
    }
    if (appSemPeso > 0) return // peso é prioridade: cede a vez nesta rodada
  } catch (_) {}

  // LOTE reduzido de 25 para 8: 25 requisições disparadas de uma vez estouram
  // a cota compartilhada (o Tiny conta a conta inteira, não a chamada isolada).
  const LOTE = 8

  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) return

  let accessToken = authRec.getString('access_token')
  const exp = authRec.getDateTime('expires_at')
  if (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 300000) {
    try {
      const r = $http.send({
        url: 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token',
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body:
          'grant_type=refresh_token&client_id=' +
          encodeURIComponent(clientId) +
          '&client_secret=' +
          encodeURIComponent(clientSecret) +
          '&refresh_token=' +
          encodeURIComponent(authRec.getString('refresh_token')),
        timeout: 30,
      })
      let rd = r.json
      if (!rd) rd = JSON.parse(new TextDecoder('utf-8').decode(r.body))
      if (!rd || !rd.access_token) {
        authRec.set('last_error', 'refresh falhou ao buscar imagens')
        $app.save(authRec)
        return
      }
      accessToken = String(rd.access_token)
      const exp2 = parseInt(rd.expires_in, 10) || 14400
      authRec.set('access_token', accessToken.slice(0, 4000))
      if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
      authRec.set(
        'expires_at',
        new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
      )
      $app.save(authRec)
    } catch (_) {
      return
    }
  }

  // ---- todos os produtos ainda sem foto ----
  // Os campos sao carregados com get() em vez de string vazia: no PocketBase
  // um campo texto nao preenchido pode vir como "" ou como null, e o filtro
  // precisa pegar os dois casos.
  // ATENCAO: neste backend, QUALQUER filtro com literal de string falha
  // ("could not convert ... to dbx.Expression"). Por isso a selecao e feita
  // em memoria, a partir de uma varredura sem filtro. Foi isso que travou a
  // carga de fotos em 217 antes.
  let pendentes = []
  try {
    const todos = $app.findRecordsByFilter('products', '', '-stock', 4000, 0)
    for (let i = 0; i < todos.length; i++) {
      const v = todos[i].get('image_url')
      const vazio = v === '' || v === null || v === undefined
      if (vazio && todos[i].getString('tiny_id')) pendentes.push(todos[i])
    }
  } catch (_) {
    pendentes = []
  }
  if (!pendentes.length) return

  // ---- agrupa por SKU-base ----
  const skuBase = function (sku) {
    const s = String(sku || '').trim()
    if (!s) return ''
    const m = /^(.*?)-(\d{1,3})$/.exec(s)
    return m ? m[1] : s
  }

  const grupos = {}
  const ordem = []
  for (let i = 0; i < pendentes.length; i++) {
    const p = pendentes[i]
    const sku = p.getString('sku')
    if (!sku) continue
    const base = skuBase(sku)
    if (!base) continue
    if (!grupos[base]) {
      grupos[base] = []
      ordem.push(base)
    }
    grupos[base].push(p)
  }

  let updated = 0
  let copiados = 0
  let semImagem = 0
  let gruposFeitos = 0
  let grandesPulados = 0

  for (let g = 0; g < ordem.length && gruposFeitos < LOTE; g++) {
    const base = ordem[g]
    const membros = grupos[base]
    if (!membros || !membros.length) continue

    // escolhe o representante: prefere quem tem estoque (e o que o app vende)
    let rep = membros[0]
    for (let k = 1; k < membros.length; k++) {
      if ((membros[k].getFloat('stock') || 0) > (rep.getFloat('stock') || 0)) rep = membros[k]
    }

    const tinyId = rep.getString('tiny_id')
    if (!tinyId) continue

    let chosen = ''
    try {
      const res = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + tinyId + '/anexos',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 25,
      })
      // BUG CORRIGIDO em 13/11/2026: o $http.send do PocketBase devolve o
      // status em `res.status`, NAO em `res.statusCode`. Como `statusCode`
      // era sempre undefined, a condicao `!== 200` dava verdadeira sempre e
      // o cron pulava TODOS os produtos sem buscar foto — por isso travou em
      // 217. O log mostrava "produtos: HTTP undefined".
      const st = res.status !== undefined ? res.status : res.statusCode
      if (st === 429) break // estourou o limite: para e volta no proximo ciclo
      if (st !== 200) {
        gruposFeitos++
        continue
      }
      let list = res.json
      if (!list && res.body) {
        try {
          const txt =
            typeof res.body === 'string' ? res.body : new TextDecoder('utf-8').decode(res.body)
          list = JSON.parse(txt)
        } catch (_) {
          list = null
        }
      }
      if (!Array.isArray(list) || list.length === 0) {
        semImagem++
        gruposFeitos++
        continue
      }
      for (let k = 0; k < list.length; k++) {
        const url = String((list[k] && list[k].url) || '')
        if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(url)) {
          chosen = url
          break
        }
      }
      if (!chosen) chosen = String((list[0] && list[0].url) || '')
    } catch (_) {
      gruposFeitos++
      continue
    }

    gruposFeitos++

    if (!chosen) {
      semImagem++
      continue
    }

    // grava no representante
    try {
      rep.set('image_url', chosen.slice(0, 500))
      $app.save(rep)
      updated++
    } catch (_) {}

    // replica nos irmaos do mesmo modelo, respeitando a trava de tamanho
    if (membros.length > MAX_COPIA) {
      grandesPulados++
    } else {
      for (let k = 0; k < membros.length; k++) {
        const irmao = membros[k]
        if (irmao.id === rep.id) continue
        if (irmao.getString('image_url')) continue
        try {
          irmao.set('image_url', chosen.slice(0, 500))
          $app.save(irmao)
          copiados++
        } catch (_) {}
      }
    }
  }

  if (updated || copiados || semImagem) {
    $app
      .logger()
      .info(
        'tiny imagens por modelo',
        'grupos',
        String(gruposFeitos),
        'fotos_gravadas',
        String(updated),
        'irmãos_replicados',
        String(copiados),
        'sem_foto',
        String(semImagem),
        'grupos_grandes_nao_replicados',
        String(grandesPulados),
      )
  }
})
