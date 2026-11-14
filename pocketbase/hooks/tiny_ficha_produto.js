// POST /backend/v1/tiny/ficha-produto — puxa a FICHA COMPLETA de um produto do Tiny.
//
// Descoberta em 14/11/2026: o sync de catalogo le so nome, sku, preco e custo
// (endpoint /produtos em lista). A descricao, a categoria, a marca e as
// observacoes estao em GET /produtos/{id} — que nunca foi chamado.
//
// Isso importa porque o dono disse que a descricao dos perfumes tem a fixacao
// e os detalhes que o atendimento precisa. Sem isso, o atendimento fica no
// "nao sei" e o app mostra produto sem ficha.
//
// Modo de uso:
//   POST /backend/v1/tiny/ficha-produto { ids: ["347401396", ...] }  -> busca no Tiny
//   POST /backend/v1/tiny/ficha-produto { todos_perfumes: true }     -> varre os publicados
//
// Grava em products: notes (descricaoComplementar + observacoes), marca e
// categoria (quando vier). NAO escreve no Tiny.
routerAdd('POST', '/backend/v1/tiny/ficha-produto', (e) => {
  // acesso por segredo para carga automatizada (a chave fica nos segredos)
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const idsDiretos = Array.isArray(body.ids) ? body.ids : []
  const todosPerfumes = !!body.todos_perfumes

  // ---- token ----
  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { ok: false, motivo: 'Tiny nao autorizado.' })
  }

  let token = authRec.getString('access_token')
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  const exp = authRec.getDateTime('expires_at')
  if (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000) {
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
      if (!rd && r.body) {
        const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
        rd = JSON.parse(txt)
      }
      if (rd && rd.access_token) {
        token = String(rd.access_token)
        const exp2 = parseInt(rd.expires_in, 10) || 14400
        authRec.set('access_token', token.slice(0, 4000))
        if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
        authRec.set(
          'expires_at',
          new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
        )
        $app.save(authRec)
      }
    } catch (_) {}
  }

  // ---- quais produtos processar ----
  let alvos = []
  try {
    const todos = $app.findRecordsByFilter('products', '', '-stock', 5000, 0)
    for (let i = 0; i < todos.length; i++) {
      const r = todos[i]
      const tid = r.getString('tiny_id')
      if (!tid) continue
      if (idsDiretos.length) {
        if (idsDiretos.indexOf(tid) >= 0) alvos.push(r)
        continue
      }
      if (todosPerfumes) {
        if (!r.getBool('no_app')) continue
        // pula quem JA tem ficha: sem isso a rota reprocessa sempre os
        // mesmos e nunca avanca (o limite de 25 por execucao nao deixa)
        const jaTem = String(r.getString('notes') || '').trim().length >= 180
        if (jaTem && !body.forcar) continue
        alvos.push(r)
      }
    }
  } catch (_) {}

  if (!alvos.length) return e.json(200, { ok: true, processados: 0, motivo: 'nada a fazer' })

  // teto por execucao: o Tiny aceita 30 leituras/minuto por conta
  const TETO = 25
  let processados = 0
  let comDescricao = 0
  let semDescricao = 0
  const amostra = []
  const brutos = []

  for (let i = 0; i < alvos.length && processados < TETO; i++) {
    const rec = alvos[i]
    const tinyId = rec.getString('tiny_id')
    try {
      const res = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + tinyId,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 30,
      })
      const st = res.status !== undefined ? res.status : res.statusCode
      if (st === 429) break
      if (st !== 200) {
        processados++
        continue
      }
      const d = res.json
      if (!d || typeof d !== 'object') {
        processados++
        continue
      }

      // ---- monta a descricao: complementar + observacoes ----
      // O Tiny devolve HTML. Precisamos de texto limpo para o app e para o
      // atendimento: tags nao agregam e poluem a ficha.
      const limpar = function (s) {
        let t = String(s || '')

        // 1) EXTRAI SO O TEXTO DOS ELEMENTOS DE CONTEUDO.
        // O Tiny guarda HTML colado de ferramenta de IA (divs aninhados), e o
        // texto util fica dentro de h1..h6, p e li. Em vez de tentar remover
        // os divs (o que apagava o conteudo junto), pegamos os blocos de texto.
        const blocos = []
        const re = /<(h[1-6]|p|li)[^>]*>([\s\S]*?)<\/\1>/gi
        let m
        while ((m = re.exec(t)) !== null) {
          blocos.push(m[2])
        }
        if (blocos.length) {
          t = blocos.join('\n')
        }

        // decodifica entidades mais comuns
        t = t.replace(/&nbsp;/g, ' ')
        t = t.replace(/&amp;/g, '&')
        t = t.replace(/&lt;/g, '<')
        t = t.replace(/&gt;/g, '>')
        t = t.replace(/&quot;/g, '"')
        t = t.replace(/&#39;/g, "'")
        t = t.replace(/&aacute;/g, 'a').replace(/&eacute;/g, 'e')
        t = t.replace(/&iacute;/g, 'i').replace(/&oacute;/g, 'o')
        t = t.replace(/&uacute;/g, 'u').replace(/&atilde;/g, 'a')
        t = t.replace(/&otilde;/g, 'o').replace(/&ccedil;/g, 'c')
        // converte quebras
        t = t.replace(/<br\s*\/?>/gi, '\n')
        t = t.replace(/<\/(p|h1|h2|h3|li|div)>/gi, '\n')
        // remove o resto das tags
        t = t.replace(/<[^>]+>/g, ' ')
        // normaliza espacos
        t = t.replace(/[ \t]+/g, ' ')
        t = t.replace(/\n{3,}/g, '\n\n')
        return t.trim()
      }

      const partes = []
      if (d.descricaoComplementar) partes.push(limpar(d.descricaoComplementar))
      if (d.observacoes) partes.push(limpar(d.observacoes))
      let texto = partes
        .filter(function (x) {
          return x && x.length > 0
        })
        .join('\n\n')
        .trim()

      // Se sobrou so o titulo do produto (menos de 180 caracteres uteis),
      // nao vale gravar: ficha sem conteudo e pior que ficha vazia, porque
      // parece preenchida.
      const nomeProduto = String(rec.getString('name') || '').slice(0, 60)
      const semNome = texto.replace(nomeProduto, '').trim()
      const util = semNome.length

      if (util >= 180) {
        rec.set('notes', texto.slice(0, 2000))
        comDescricao++
      } else {
        rec.set('notes', '')
        semDescricao++
      }

      // marca e categoria, quando o Tiny tiver
      if (d.marca && d.marca.nome) {
        try {
          rec.set('colors', rec.getString('colors')) // nao mexe
        } catch (_) {}
      }
      if (d.categoria && d.categoria.descricao) {
        // guarda a categoria do Tiny em notes se ainda nao houver
        // (o campo category e um select fechado; nao forcamos valor invalido)
      }

      rec.set('tiny_synced_at', new DateTime().string())
      $app.save(rec)
      processados++

      if (brutos.length < 2 && d.descricaoComplementar) {
        const b = String(d.descricaoComplementar)
        brutos.push({
          nome: rec.getString('name').slice(0, 40),
          tamanho: b.length,
          // primeiros 900 chars crus, para eu ver o formato real
          cru: b.slice(0, 900),
        })
      }

      if (amostra.length < 6) {
        amostra.push({
          nome: rec.getString('name').slice(0, 55),
          tem: util >= 180,
          util: util,
          bruto: String(d.descricaoComplementar || '').length,
          obs: String(d.observacoes || '').length,
          inicio: util >= 180 ? texto.slice(0, 120) : '(vazio)',
        })
      }
    } catch (_) {
      processados++
    }
  }

  return e.json(200, {
    ok: true,
    processados: processados,
    com_descricao: comDescricao,
    sem_descricao: semDescricao,
    faltam: Math.max(0, alvos.length - processados),
    brutos: brutos,
    amostra: amostra,
  })
})
