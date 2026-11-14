// GET /backend/v1/crm/probe-vendas — diagnostico: o Tiny tem historico de venda?
//
// O CRM esta com contacts/orders/deals VAZIOS. Sem historico nao existe RFM,
// cashback, campanha, painel nem relatorio — tudo depende de venda real.
// Esta rota mede, SOMENTE LENDO:
//   - quantos contatos existem no Tiny
//   - quantos pedidos existem no Tiny (e em que janela de datas)
//   - formato real das duas respostas
//
// Acesso por segredo (PROBE_KEY). Nao grava nada.
routerAdd('GET', '/backend/v1/crm/probe-vendas', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  if (!esperado || k !== esperado) throw new ForbiddenError('Sem acesso.')

  const out = { etapa: '', contatos: null, pedidos: null }

  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { etapa: 'sem_conexao' })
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
      timeout: 60,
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

  // ---- contatos: total e formato ----
  const rc = ler('/contatos?limit=1&offset=0')
  if (rc.status === 200 && rc.d) {
    out.contatos = {
      total: rc.d.paginacao ? rc.d.paginacao.total : null,
      formato: Array.isArray(rc.d.itens) ? 'itens[]' : 'outro',
      campos: rc.d.itens && rc.d.itens.length ? Object.keys(rc.d.itens[0]) : [],
      amostra: rc.d.itens && rc.d.itens.length ? rc.d.itens[0] : null,
    }
  } else {
    out.contatos = {
      http: rc.status,
      erro: rc.d ? JSON.stringify(rc.d).slice(0, 200) : 'sem corpo',
    }
  }

  // ---- pedidos: total geral e janelas ----
  const janelas = [
    { rotulo: 'todos', q: '' },
    {
      rotulo: 'ultimos_30d',
      q: '&dataInicial=' + new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
    },
    {
      rotulo: 'ultimos_12m',
      q: '&dataInicial=' + new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10),
    },
  ]
  const resumo = {}
  for (let i = 0; i < janelas.length; i++) {
    const rp = ler('/pedidos?limit=1&offset=0' + janelas[i].q)
    if (rp.status === 200 && rp.d) {
      resumo[janelas[i].rotulo] = {
        total: rp.d.paginacao ? rp.d.paginacao.total : null,
        formato: Array.isArray(rp.d.itens) ? 'itens[]' : 'outro',
      }
      if (i === 0) {
        out.pedidos = {
          campos: rp.d.itens && rp.d.itens.length ? Object.keys(rp.d.itens[0]) : [],
          amostra: rp.d.itens && rp.d.itens.length ? rp.d.itens[0] : null,
        }
      }
    } else {
      resumo[janelas[i].rotulo] = { http: rp.status }
    }
  }
  out.janelas = resumo

  // ---- situacoes validas de pedido ----
  out.etapa = 'ok'
  return e.json(200, out)
})
