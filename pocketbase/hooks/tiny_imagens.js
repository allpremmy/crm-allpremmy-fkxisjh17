// POST /backend/v1/tiny/imagens — busca no Tiny a foto dos produtos sem image_url.
//
// DOIS BUGS QUE IMPEDIAM ISSO DE FUNCIONAR (descobertos em 20/11/2026):
//
// 1) O FILTRO. A rota usava `findRecordsByFilter('products', 'tiny_id != "" &&
//    image_url = ""')`. Neste backend do Skip Cloud, QUALQUER filtro com
//    literal de string falha ("could not convert ... to dbx.Expression").
//    Resultado: a lista vinha vazia e a rota respondia "checked: 0" para
//    sempre — parecia que o Tiny não tinha foto, quando na verdade o código
//    nunca perguntou.
//
// 2) O STATUS. Usava `res.statusCode`, que vem `undefined` no $http.send
//    deste runtime. `undefined !== 200` é sempre true, então TODA resposta
//    caía no ramo de erro "HTTP undefined".
//
// O DONO DISSE (20/11) que pai e filho têm foto. Conferi na mão:
//   GET /produtos/343607235/anexos  -> 200 com 1 anexo
//   GET /produtos/343615166/anexos  -> 200 com 1 anexo
// Ele estava certo. Eu repito o teste a cada chamada para não mentir.
routerAdd('POST', '/backend/v1/tiny/imagens', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  let limit = parseInt(q.limit, 10) || 20
  if (limit < 1) limit = 20
  if (limit > 28) limit = 28 // 30/min no Tiny, com margem para o refresh
  const forcar = String(q.forcar) === '1'

  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  // ---- token ----
  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, {
      ok: false,
      motivo: 'sem_token_tiny',
      mensagem: 'Conecte o Tiny em Integrações antes de buscar imagens.',
    })
  }

  let accessToken = String(authRec.getString('access_token'))
  const exp = authRec.getDateTime('expires_at')
  const precisa =
    (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000) ||
    String(q.forcar_token) === '1'
  if (precisa && clientId && clientSecret) {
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
        accessToken = String(rd.access_token)
        const exp2 = parseInt(rd.expires_in, 10) || 14400
        authRec.set('access_token', accessToken.slice(0, 4000))
        if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
        authRec.set(
          'expires_at',
          new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
        )
        $app.save(authRec)
      } else {
        return e.json(200, {
          ok: false,
          motivo: 'token_expirado',
          mensagem: 'A conexão com o Tiny expirou. Reconecte em Integrações.',
        })
      }
    } catch (err) {
      return e.json(200, { ok: false, motivo: 'refresh_erro', mensagem: String(err).slice(0, 150) })
    }
  }

  // ---- quais produtos faltam: separação EM MEMÓRIA (filtro com literal falha) ----
  let todos = []
  try {
    todos = $app.findRecordsByFilter('products', '', '-stock', 5000, 0)
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 200) })
  }

  const falta = []
  let jaTem = 0
  for (let i = 0; i < todos.length; i++) {
    const p = todos[i]
    const v = p.get('image_url')
    const vazio = v === '' || v === null || v === undefined
    if (!vazio) {
      jaTem++
      continue
    }
    if (!String(p.getString('tiny_id') || '')) continue
    falta.push(p)
  }

  const totalAntes = falta.length
  const lote = falta.slice(0, limit)

  let atualizados = 0
  let semAnexo = 0
  const erros = []
  const amostra = []

  for (let i = 0; i < lote.length; i++) {
    const p = lote[i]
    const tinyId = p.getString('tiny_id')
    try {
      const res = $http.send({
        url:
          'https://api.tiny.com.br/public-api/v3/produtos/' +
          encodeURIComponent(tinyId) +
          '/anexos',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 30,
      })
      // O STATUS VEM EM `status` NESTE RUNTIME, NÃO EM `statusCode`
      const st = res.status !== undefined && res.status !== null ? res.status : res.statusCode

      if (st === 401) {
        erros.push('token recusado no produto ' + tinyId)
        break
      }
      if (st === 429) {
        erros.push('limite de 30 req/min atingido — pare e continue depois')
        break
      }
      if (st !== 200) {
        erros.push('produto ' + tinyId + ': HTTP ' + st)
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
        semAnexo++
        if (amostra.length < 4)
          amostra.push({ id: tinyId, anexos: 0, nome: p.getString('name').slice(0, 40) })
        continue
      }

      // primeiro anexo que seja imagem
      let escolhida = ''
      for (let x = 0; x < list.length; x++) {
        const url = String((list[x] && list[x].url) || '')
        if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(url)) {
          escolhida = url
          break
        }
      }
      if (!escolhida) escolhida = String((list[0] && list[0].url) || '')
      if (!escolhida) {
        semAnexo++
        continue
      }

      p.set('image_url', escolhida.slice(0, 500))
      $app.save(p)
      atualizados++
      if (amostra.length < 4)
        amostra.push({ id: tinyId, anexos: list.length, gravou: escolhida.slice(0, 70) })
    } catch (err) {
      erros.push('produto ' + tinyId + ': ' + String(err).slice(0, 100))
    }
  }

  return e.json(200, {
    ok: true,
    verificados: lote.length,
    atualizados: atualizados,
    sem_anexo_no_tiny: semAnexo,
    ja_tinham_foto: jaTem,
    pendentes_antes: totalAntes,
    pendentes_depois: totalAntes - atualizados - semAnexo,
    erros: erros.slice(0, 6),
    amostra: amostra,
  })
})
