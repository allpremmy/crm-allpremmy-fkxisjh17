// GET /backend/v1/crm/probe-pedidos-situacao — conta pedidos por SITUACAO no Tiny.
//
// MOTIVO: o dono viu no painel do Tiny "13 enviados aguardando entrega" e
// "13 cancelados". O CRM mostra 27 enviados e 19 cancelados. Preciso saber
// qual esta certo e por que diverge — pode ser janela de data, filtro da
// tela do Tiny, ou erro no meu mapa de situacao.
//
// Consulta GET /pedidos?situacao=N para cada codigo e devolve o total que o
// Tiny declara. Somente leitura. Acesso por PROBE_KEY.
routerAdd('GET', '/backend/v1/crm/probe-pedidos-situacao', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  if (!esperado || k !== esperado) throw new ForbiddenError('Sem acesso.')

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

  const ler = function (caminho) {
    const res = $http.send({
      url: 'https://api.tiny.com.br/public-api/v3' + caminho,
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 45,
    })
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
    return { status: res.status !== undefined ? res.status : res.statusCode, d: d }
  }

  // nomes como o Tiny documenta
  const situacoes = [
    { cod: 0, nome: 'Aberta' },
    { cod: 1, nome: 'Faturada' },
    { cod: 2, nome: 'Cancelada' },
    { cod: 3, nome: 'Aprovada' },
    { cod: 4, nome: 'Preparando Envio' },
    { cod: 5, nome: 'Enviada' },
    { cod: 6, nome: 'Entregue' },
    { cod: 7, nome: 'Pronto Envio' },
    { cod: 8, nome: 'Dados Incompletos' },
    { cod: 9, nome: 'Nao Entregue' },
    { cod: 10, nome: 'Em Devolucao' },
  ]

  const porSituacao = {}
  let somaTodas = 0

  for (let i = 0; i < situacoes.length; i++) {
    const s = situacoes[i]
    const r = ler('/pedidos?limit=1&offset=0&situacao=' + s.cod)
    if (r.status === 200 && r.d && r.d.paginacao) {
      const total = r.d.paginacao.total || 0
      porSituacao[s.cod] = { nome: s.nome, total: total }
      somaTodas += total
    } else {
      porSituacao[s.cod] = { nome: s.nome, total: null, http: r.status }
    }
  }

  // total geral sem filtro, para comparar
  const geral = ler('/pedidos?limit=1&offset=0')
  const totalGeral = geral.d && geral.d.paginacao ? geral.d.paginacao.total : null

  // o que o CRM tem gravado, por status
  const doCrm = {}
  try {
    const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 20000, 0)
    for (let i = 0; i < pedidos.length; i++) {
      const o = pedidos[i]
      const st = o.getString('status') || 'sem_status'
      const sit = o.getInt('situacao_tiny')
      if (!doCrm[st]) doCrm[st] = { total: 0, situacoes_tiny: {} }
      doCrm[st].total++
      doCrm[st].situacoes_tiny[sit] = (doCrm[st].situacoes_tiny[sit] || 0) + 1
    }
  } catch (_) {}

  return e.json(200, {
    tiny_por_situacao: porSituacao,
    tiny_total_geral: totalGeral,
    soma_das_situacoes: somaTodas,
    crm_por_status: doCrm,
    observacao:
      'Se a soma das situacoes nao bate com o total geral, o Tiny pode ter pedidos em situacao nao listada. O campo situacoes_tiny do CRM mostra de qual codigo do Tiny cada status veio.',
  })
})
