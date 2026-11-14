// Cron `tiny_dimensoes_lote` — varre o catálogo importando PESO E MEDIDAS do Tiny.
//
// Contexto (14/11/2026): a listagem /produtos do Tiny não traz dimensões, só a
// ficha individual /produtos/{id}. São 3.417 produtos e o Tiny aceita 30
// requisições/minuto — uma varredura completa é longa e precisa de paciência.
//
// RITMO MEDIDO, NÃO ESTIMADO (14/11/2026): a primeira tentativa foi 20 produtos
// a cada 2 minutos. Bateu em 429 no 8º produto. O limite de 30/min do Tiny não
// é contado por requisição nossa isolada: a conta inteira divide a cota, e o
// sync diário, o cron de fotos e as telas do CRM consomem junto.
//
// Ajuste: 10 produtos a cada 3 minutos = ~3,3 req/min. Lento de propósito.
// São 3.417 produtos, então a varredura leva ~17 horas — mas roda sozinha, de
// madrugada inclusive, e nunca derruba a integração para quem está usando o
// CRM. Frete correto em 17 horas é melhor que catálogo fora do ar por 10
// minutos. Quando voltar 429, o laço para e o próximo ciclo continua.
//
// Prioridade: publicados no app primeiro (são os que o cliente vê e cota),
// depois o resto do catálogo. Assim o frete fica correto onde importa.
//
// A lógica de busca e gravação vive na rota tiny_dimensoes.js; aqui só se
// chama a mesma função por um segundo caminho. Como o JSVM não compartilha
// função entre arquivos, o laço é repetido — é o preço de rodar sem sessão.
cronAdd('tiny_dimensoes_lote', '*/3 * * * *', () => {
  const LOTE = 10

  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) return

  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''
  let token = authRec.getString('access_token')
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
      if (!rd && r.body) rd = JSON.parse(new TextDecoder('utf-8').decode(r.body))
      if (!rd || !rd.access_token) return
      token = String(rd.access_token)
      const exp2 = parseInt(rd.expires_in, 10) || 14400
      authRec.set('access_token', token.slice(0, 4000))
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

  // varredura em memória (filtro com literal de texto falha neste backend)
  let todos = []
  try {
    todos = $app.findRecordsByFilter('products', '', '-stock', 4000, 0)
  } catch (_) {
    return
  }

  const cand = []
  for (let i = 0; i < todos.length; i++) {
    const r = todos[i]
    if (!r.getString('tiny_id')) continue
    if (r.getFloat('peso_kg') > 0) continue
    cand.push(r)
  }
  if (!cand.length) return

  const pesoOrdem = function (r) {
    let p = 0
    if (r.getBool('no_app')) p += 1000000
    p += (r.getFloat('stock') || 0) * 1000
    return p
  }
  cand.sort(function (a, b) {
    return pesoOrdem(b) - pesoOrdem(a)
  })
  const lote = cand.slice(0, LOTE)

  const arred = function (v, casas) {
    const f = Math.pow(10, casas)
    return Math.round(Number(v) * f) / f
  }

  let ok = 0
  let vazios = 0
  let falhas = 0
  let comPeso = 0

  for (let i = 0; i < lote.length; i++) {
    const rec = lote[i]
    const tinyId = rec.getString('tiny_id')
    try {
      const res = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + encodeURIComponent(tinyId),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 30,
      })
      const st = res.status !== undefined ? res.status : res.statusCode
      if (st === 429) break
      if (st !== 200) {
        falhas++
        continue
      }
      let d = res.json
      if (!d && res.body) {
        try {
          const txt =
            typeof res.body === 'string' ? res.body : new TextDecoder('utf-8').decode(res.body)
          d = JSON.parse(txt)
        } catch (_) {
          d = null
        }
      }
      if (!d) {
        falhas++
        continue
      }
      const dim = d.dimensoes || {}
      const bruto = Number(dim.pesoBruto) || 0
      const liquido = Number(dim.pesoLiquido) || 0
      const p = bruto > 0 ? bruto : liquido
      const alt = Number(dim.altura) || 0
      const lar = Number(dim.largura) || 0
      const com = Number(dim.comprimento) || 0
      let gravou = false
      if (p > 0) {
        rec.set('peso_kg', arred(p, 3))
        gravou = true
        comPeso++
      }
      if (alt > 0) {
        rec.set('altura_cm', arred(alt, 2))
        gravou = true
      }
      if (lar > 0) {
        rec.set('largura_cm', arred(lar, 2))
        gravou = true
      }
      if (com > 0) {
        rec.set('comprimento_cm', arred(com, 2))
        gravou = true
      }
      try {
        const atual = String(rec.getString('tags') || '').trim()
        const novas = []
        if (d.marca && d.marca.nome) novas.push(String(d.marca.nome).toLowerCase())
        if (d.categoria && d.categoria.caminhoCompleto) {
          const partes = String(d.categoria.caminhoCompleto).split('->')
          for (let x = 0; x < partes.length; x++) {
            const t = partes[x].trim().toLowerCase()
            if (t && novas.indexOf(t) < 0) novas.push(t)
          }
        }
        if (d.seo && Array.isArray(d.seo.keywords)) {
          for (let x = 0; x < d.seo.keywords.length; x++) {
            const t = String(d.seo.keywords[x] || '')
              .trim()
              .toLowerCase()
            if (t && novas.indexOf(t) < 0) novas.push(t)
          }
        }
        const juntas = atual
          ? atual
              .split(',')
              .map(function (s) {
                return s.trim()
              })
              .filter(function (s) {
                return s
              })
          : []
        for (let x = 0; x < novas.length; x++) {
          if (juntas.indexOf(novas[x]) < 0 && juntas.length < 12) juntas.push(novas[x])
        }
        const final = juntas.join(', ').slice(0, 200)
        if (final && final !== atual) rec.set('tags', final)
      } catch (_) {}

      rec.set('tiny_synced_at', new DateTime().string())
      $app.save(rec)
      if (gravou) ok++
      else vazios++
    } catch (_) {
      falhas++
    }
  }

  // relatório enxuto: quem acompanha quer saber se ainda falta trabalho
  let faltam = 0
  try {
    const depois = $app.findRecordsByFilter('products', '', '-stock', 4000, 0)
    for (let i = 0; i < depois.length; i++) {
      if (depois[i].getString('tiny_id') && !(depois[i].getFloat('peso_kg') > 0)) faltam++
    }
  } catch (_) {}

  $app
    .logger()
    .info(
      'tiny dimensoes lote',
      'gravados',
      String(ok),
      'sem_dimensao_no_tiny',
      String(vazios),
      'falhas',
      String(falhas),
      'com_peso',
      String(comPeso),
      'faltam',
      String(faltam),
    )
})
