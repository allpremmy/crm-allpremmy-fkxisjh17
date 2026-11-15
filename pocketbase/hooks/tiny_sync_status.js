// POST /backend/v1/tiny/sync-status — atualiza o status dos pedidos EM ABERTO.
//
// POR QUE: o Tiny tem 291 entregues e o CRM 289. Dois pedidos mudaram de
// status depois da importacao e o CRM ficou defasado — o que trava o NPS
// (a regua espera 'entregue') e distorce o painel.
//
// COMO: rele APENAS os pedidos que nao estao em estado final (entregue,
// cancelado). Hoje sao 27. Cada leitura e um GET /pedidos/{id}, entao o
// limite do Tiny (~5-6/min) permite fazer em 1 rodada com pausa.
//
// SOMENTE LEITURA no Tiny. Idempotente.
routerAdd('POST', '/backend/v1/tiny/sync-status', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const LOTE = Math.max(1, Math.min(15, parseInt(body.lote, 10) || 8))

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

  // mapa oficial da situacao do Tiny para o status do CRM
  const mapa = {
    0: 'rascunho',
    1: 'confirmado',
    2: 'cancelado',
    3: 'confirmado',
    4: 'producao',
    5: 'enviado',
    6: 'entregue',
    7: 'producao',
    8: 'rascunho',
    9: 'cancelado',
    10: 'enviado',
  }

  // pedidos que ainda podem mudar de status.
  // ORDENACAO CRITICA: precisa ser do MAIS ANTIGO conferido para o mais novo,
  // senao cada rodada reprocessa os mesmos 6 primeiros e nunca avanca (o lote
  // sempre pegava os mesmos). Pedido nunca conferido ('' ou nulo) vem primeiro.
  const abertos = []
  try {
    const todos = $app.findRecordsByFilter('orders', '', '-placed_at', 20000, 0)
    for (let i = 0; i < todos.length; i++) {
      const st = todos[i].getString('status')
      if (st === 'entregue' || st === 'cancelado') continue
      if (!todos[i].getString('tiny_id')) continue
      abertos.push(todos[i])
    }
    abertos.sort(function (a, b) {
      const sa = String(a.getString('status_synced_at') || '')
      const sb = String(b.getString('status_synced_at') || '')
      // vazio primeiro (nunca conferido)
      if (sa === sb) return 0
      if (!sa) return -1
      if (!sb) return 1
      return sa < sb ? -1 : 1
    })
  } catch (_) {}

  if (!abertos.length) {
    return e.json(200, { ok: true, concluido: true, processados: 0, faltam: 0, mudaram: 0 })
  }

  let processados = 0
  let mudaram = 0
  const mudancas = []
  const erros = []

  for (let i = 0; i < abertos.length && processados < LOTE; i++) {
    const o = abertos[i]
    const tid = o.getString('tiny_id')
    try {
      const res = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/pedidos/' + tid,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 30,
      })
      const st = res.status !== undefined ? res.status : res.statusCode
      if (st === 429) {
        erros.push('limite do Tiny atingido — continue depois')
        break
      }
      if (st !== 200) {
        processados++
        continue
      }
      const d = res.json
      if (!d) {
        processados++
        continue
      }

      const antes = o.getString('status')
      const sitTiny = Number(d.situacao)
      const depois = mapa[String(sitTiny)] || antes

      o.set('situacao_tiny', sitTiny)
      // o campo pode nao existir se a migracao 0034 nao rodou: nesse caso
      // o set lanca e o pedido inteiro nao salva. Por isso e protegido.
      try {
        o.set('status_synced_at', new DateTime().string())
      } catch (_) {}
      if (depois !== antes) {
        o.set('status_anterior', antes)
        o.set('status', depois)
        mudaram++
        if (mudancas.length < 10) {
          mudancas.push({
            numero: o.getString('numero_tiny'),
            de: antes,
            para: depois,
            situacao_tiny: sitTiny,
          })
        }
      }
      $app.save(o)
      processados++
    } catch (err) {
      erros.push(String(err).slice(0, 80))
      processados++
    }
  }

  // CORRECAO DO ROTULO (15/11/2026): antes `faltam` era "quantos sobraram
  // neste lote", o que nunca zerava porque o lote (6) e menor que o total de
  // abertos (26) — parecia travado. O numero util e "quantos ainda NAO foram
  // conferidos neste ciclo", contado pela data de sincronizacao.
  const inicioCiclo = Date.now() - 30 * 60 * 1000 // 30 minutos
  let semSync = 0
  try {
    const relidos = $app.findRecordsByFilter('orders', '', '-placed_at', 20000, 0)
    for (let i = 0; i < relidos.length; i++) {
      const st2 = relidos[i].getString('status')
      if (st2 === 'entregue' || st2 === 'cancelado') continue
      if (!relidos[i].getString('tiny_id')) continue
      const dt = relidos[i].getDateTime('status_synced_at')
      const ts = dt && !dt.isZero() ? dt.time().unix() * 1000 : 0
      if (ts < inicioCiclo) semSync++
    }
  } catch (_) {}
  const faltam = semSync

  try {
    $app
      .logger()
      .info(
        'sync status',
        'processados',
        String(processados),
        'mudaram',
        String(mudaram),
        'faltam',
        String(faltam),
      )
  } catch (_) {}

  return e.json(200, {
    ok: true,
    concluido: faltam <= 0,
    processados: processados,
    mudaram: mudaram,
    mudancas: mudancas,
    abertos_total: abertos.length,
    faltam: faltam,
    erros: erros.slice(0, 5),
  })
})
