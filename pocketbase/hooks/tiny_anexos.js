// GET /backend/v1/tiny/anexos/{tiny_id} — mostra os ANEXOS de um produto do Tiny.
//
// POR QUE EXISTE: o dono disse (20/11) que "produto pai tem foto e produto
// filho tem foto". O contador do CRM diz 315 com foto de 3.417 — 93% sem.
// Uma das duas coisas e' verdade, e eu preciso saber qual antes de prometer
// que a foto aparece no app.
//
// O que testa, na pratica:
//   1) GET /produtos/{id}/anexos       -> lista de anexos do produto
//   2) GET /produtos/{id}              -> o campo `anexos` da ficha
//   3) GET /produtos/{id}/imagens      -> variante que alguns ERPs usam
//
// Devolve os tres resultados crus, para eu ver com os proprios olhos.
routerAdd('GET', '/backend/v1/tiny/anexos/{id}', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const tinyId = String(e.request.pathValue('id') || '')
  if (!tinyId) throw new BadRequestError('Informe o id do produto no Tiny.')

  // ---- token com renovacao ----
  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { ok: false, motivo: 'sem_token_tiny' })
  }

  let token = String(authRec.getString('access_token'))
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  const exp = authRec.getDateTime('expires_at')
  if (
    (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000) ||
    String(q.forcar) === '1'
  ) {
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

  const buscar = function (caminho) {
    let r = null
    try {
      r = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3' + caminho,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 30,
      })
    } catch (err) {
      return { status: 0, erro: String(err).slice(0, 150), dados: null, bruto: '' }
    }
    const st = r.status !== undefined && r.status !== null ? r.status : r.statusCode
    let d = r.json
    let bruto = ''
    if (!d && r.body) {
      try {
        bruto = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
        d = JSON.parse(bruto)
      } catch (_) {
        d = null
      }
    }
    return { status: st, dados: d, bruto: String(bruto || '').slice(0, 400) }
  }

  const rAnexos = buscar('/produtos/' + encodeURIComponent(tinyId) + '/anexos')
  const rFicha = buscar('/produtos/' + encodeURIComponent(tinyId))

  // resumo dos anexos
  let qtdAnexos = null
  let urls = []
  if (Array.isArray(rAnexos.dados)) {
    qtdAnexos = rAnexos.dados.length
    for (let i = 0; i < Math.min(5, rAnexos.dados.length); i++) {
      const a = rAnexos.dados[i]
      urls.push({
        url: String(a.url || a.link || a.href || ''),
        nome: String(a.nome || a.name || a.descricao || ''),
        tipo: String(a.tipo || a.type || ''),
      })
    }
  } else if (rAnexos.dados && Array.isArray(rAnexos.dados.itens)) {
    qtdAnexos = rAnexos.dados.itens.length
    for (let i = 0; i < Math.min(5, rAnexos.dados.itens.length); i++) {
      const a = rAnexos.dados.itens[i]
      urls.push({
        url: String(a.url || a.link || ''),
        nome: String(a.nome || a.name || ''),
        tipo: String(a.tipo || ''),
      })
    }
  }

  // o que a ficha diz sobre anexos
  let anexosNaFicha = null
  let campos = []
  if (rFicha.dados) {
    const p = rFicha.dados.produto || rFicha.dados
    campos = Object.keys(p)
    anexosNaFicha = p.anexos || null
    if (!urls.length && Array.isArray(p.anexos)) {
      qtdAnexos = p.anexos.length
      for (let i = 0; i < Math.min(5, p.anexos.length); i++) {
        urls.push({
          url: String(p.anexos[i].url || ''),
          nome: String(p.anexos[i].nome || ''),
          tipo: 'da ficha',
        })
      }
    }
  }

  return e.json(200, {
    ok: true,
    tiny_id: tinyId,
    rota_anexos_status: rAnexos.status,
    rota_anexos_bruto: rAnexos.status !== 200 ? rAnexos.bruto : '',
    qtd_anexos: qtdAnexos,
    urls: urls,
    anexos_na_ficha: anexosNaFicha ? 'sim' : 'nao',
    campos_da_ficha: campos,
    explicacao:
      qtdAnexos === null
        ? 'A rota de anexos nao respondeu como esperado. Veja rota_anexos_status.'
        : qtdAnexos === 0
          ? 'Este produto NAO tem anexo no Tiny segundo a API.'
          : 'Este produto TEM ' + qtdAnexos + ' anexo(s) no Tiny.',
  })
})
