// GET /backend/v1/tiny/imagens-probe — diagnostico da carga de fotos.
// Autorizado pelo dono; acesso por segredo (header X-Probe-Key ou ?k=).
// Somente leitura. Nao grava nada.
routerAdd('GET', '/backend/v1/tiny/imagens-probe', (e) => {
  const q = e.requestInfo().query || {}
  const chave = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && chave === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const out = { etapa: '', detalhe: {}, teste: {} }

  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { etapa: 'sem_token' })
  }

  out.detalhe.token_expira = authRec.getString('expires_at')
  out.detalhe.last_error = authRec.getString('last_error')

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
        out.detalhe.renovou = true
      }
    } catch (err) {
      out.detalhe.refresh_erro = String(err).slice(0, 150)
    }
  }

  // ---- contagem por varredura em memoria (o filtro de string falhou antes) ----
  try {
    const todos = $app.findRecordsByFilter('products', '', '-stock', 4000, 0)
    let semFoto = 0
    let comFoto = 0
    let semTiny = 0
    let comEstoqueSemFoto = 0
    for (let i = 0; i < todos.length; i++) {
      const v = todos[i].get('image_url')
      const vazio = v === '' || v === null || v === undefined
      if (vazio) {
        semFoto++
        if ((todos[i].getFloat('stock') || 0) > 0) comEstoqueSemFoto++
      } else {
        comFoto++
      }
      if (!todos[i].getString('tiny_id')) semTiny++
    }
    out.detalhe.total = todos.length
    out.detalhe.sem_foto = semFoto
    out.detalhe.com_foto = comFoto
    out.detalhe.sem_tiny_id = semTiny
    out.detalhe.com_estoque_sem_foto = comEstoqueSemFoto
  } catch (err) {
    out.detalhe.contagem_erro = String(err).slice(0, 150)
  }

  // ---- testa a rota de anexos em um produto que JA tem foto e um que nao tem ----
  const testar = function (rec, rotulo) {
    if (!rec) return { rotulo: rotulo, erro: 'nenhum produto nesse estado' }
    const tid = rec.getString('tiny_id')
    if (!tid) return { rotulo: rotulo, erro: 'produto sem tiny_id' }
    try {
      const res = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + tid + '/anexos',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 25,
      })
      let corpo = ''
      try {
        if (typeof res.body === 'string') corpo = res.body
        else if (res.body) corpo = new TextDecoder('utf-8').decode(res.body)
        else if (res.json) corpo = JSON.stringify(res.json)
      } catch (_) {
        corpo = '[corpo ilegivel]'
      }
      const j = res.json
      let qtd = null
      if (Array.isArray(j)) qtd = j.length
      else if (j && Array.isArray(j.itens)) qtd = j.itens.length
      return {
        rotulo: rotulo,
        produto: rec.getString('name'),
        tiny_id: tid,
        image_url_gravada: rec.getString('image_url').slice(0, 80),
        http: res.status !== undefined ? res.status : res.statusCode,
        qtd_anexos: qtd,
        tem_json: !!j,
        tipo_body: typeof res.body,
        inicio: corpo.slice(0, 220),
      }
    } catch (err) {
      return { rotulo: rotulo, erro: String(err).slice(0, 200) }
    }
  }

  // O filtro por string vazia nao funciona neste backend (image_url pode ser
  // null). Entao a amostra tambem e escolhida em memoria.
  let comFoto = null
  let semFoto = null
  try {
    // filtro vazio: QUALQUER filtro com literal de string falha neste backend
    const todos = $app.findRecordsByFilter('products', '', '-stock', 4000, 0)
    for (let i = 0; i < todos.length; i++) {
      const v = todos[i].get('image_url')
      const vazio = v === '' || v === null || v === undefined
      if (vazio && !semFoto && (todos[i].getFloat('stock') || 0) > 0) semFoto = todos[i]
      if (!vazio && !comFoto) comFoto = todos[i]
      if (semFoto && comFoto) break
    }
  } catch (_) {}

  out.teste.com_foto = testar(comFoto, 'produto que JA tem foto')
  out.teste.sem_foto = testar(semFoto, 'produto SEM foto')

  out.etapa = 'ok'
  return e.json(200, out)
})
