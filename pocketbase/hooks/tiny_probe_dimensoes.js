// GET/POST /backend/v1/tiny/probe-dimensoes — inspeção crua de UM produto do Tiny.
// Objetivo (14/11/2026): ver o formato exato de `dimensoes`, `estoque` e
// `precos` antes de escrever o importador. O dono confirmou que o cadastro do
// Tiny (marketplaces) está todo preenchido; a listagem /produtos NÃO traz
// dimensões, só GET /produtos/{id} traz.
routerAdd('POST', '/backend/v1/tiny/probe-dimensoes', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const ids = Array.isArray(body.ids) ? body.ids : []
  if (!ids.length) throw new BadRequestError('Informe ids.')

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
        authRec.set('access_token', token.slice(0, 4000))
        if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
        const exp2 = parseInt(rd.expires_in, 10) || 14400
        authRec.set(
          'expires_at',
          new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
        )
        $app.save(authRec)
      }
    } catch (_) {}
  }

  const out = []
  for (let i = 0; i < ids.length && i < 5; i++) {
    const res = $http.send({
      url: 'https://api.tiny.com.br/public-api/v3/produtos/' + encodeURIComponent(String(ids[i])),
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 30,
    })
    const st = res.status !== undefined ? res.status : res.statusCode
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
    out.push({
      id: String(ids[i]),
      status: st,
      descricao: d ? d.descricao : null,
      sku: d ? d.sku : null,
      tipo: d ? d.tipo : null,
      tipoVariacao: d ? d.tipoVariacao : null,
      dimensoes: d ? d.dimensoes : null,
      estoque: d ? d.estoque : null,
      precos: d ? d.precos : null,
      unidade: d ? d.unidade : null,
      seo: d ? d.seo : null,
      marca: d ? d.marca : null,
      categoria: d ? d.categoria : null,
      // o que interessa agora: como o Tiny guarda cor e tamanho da variação
      variacoes: d && d.variacoes ? d.variacoes : null,
      produtoPai: d && d.produtoPai ? d.produtoPai : null,
      // todas as chaves de primeiro nível, para não escapar nada
      chaves: d ? Object.keys(d) : null,
    })
  }
  return e.json(200, { ok: true, itens: out })
})
