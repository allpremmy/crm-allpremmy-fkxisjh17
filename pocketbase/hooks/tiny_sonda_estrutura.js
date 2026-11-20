// Sonda: mostra a ESTRUTURA REAL de um produto do Tiny, sem gravar nada.
//
// Serve para eu ver com os proprios olhos se `variacoes[]` existe no
// GET /produtos/{id} e qual o formato de `grade`. Sem isso eu estaria
// programando no escuro — e ja errei uma vez assumindo que a listagem
// trazia as variacoes.
//
// Uso:
//   GET /crm/tiny/sonda?k=CHAVE              -> lista e conta P/V/N
//   GET /crm/tiny/sonda?k=CHAVE&id=347401396 -> devolve o JSON cru do produto
routerAdd('GET', '/backend/v1/crm/tiny/sonda', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  // ---- token com renovacao ----
  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { ok: false, motivo: 'sem_token' })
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
        timeout: 45,
      })
    } catch (err) {
      return { status: 0, data: null, erro: 'excecao: ' + String(err).slice(0, 200) }
    }
    // o status vem em `status` em umas versoes e em `statusCode` em outras
    const st = r.status !== undefined && r.status !== null ? r.status : r.statusCode
    let d = r.json
    if (!d && r.body) {
      try {
        const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
        d = JSON.parse(txt)
      } catch (_) {
        d = null
      }
    }
    return {
      status: st,
      data: d,
      corpo_bruto: d ? '' : String(r.body || '').slice(0, 300),
    }
  }

  // ---- modo: produto unico ----
  const idPedido = String(q.id || '')
  if (idPedido) {
    const r = buscar('/produtos/' + encodeURIComponent(idPedido))
    if (r.status !== 200 || !r.data) {
      return e.json(200, { ok: false, status: r.status, erro: 'nao retornou 200' })
    }
    const p = r.data.produto || r.data
    const variacoes = p.variacoes || []
    // devolve o cru mas cortado, para nao estourar a resposta
    const amostraVar = []
    for (let i = 0; i < Math.min(3, variacoes.length); i++) {
      amostraVar.push(variacoes[i])
    }
    return e.json(200, {
      ok: true,
      id: idPedido,
      tem_variacoes: variacoes.length,
      tipo_variacao: p.tipoVariacao || p.tipo || null,
      chaves_do_objeto: Object.keys(p),
      variacoes_amostra: amostraVar,
      grade_do_pai: p.grade || null,
    })
  }

  // ---- modo: listagem ----
  const limite = Math.min(100, Math.max(1, parseInt(q.limite, 10) || 100))
  const offset = Math.max(0, parseInt(q.offset, 10) || 0)
  const r = buscar('/produtos?situacao=A&limit=' + limite + '&offset=' + offset)

  if (r.status !== 200 || !r.data || !r.data.itens) {
    return e.json(200, {
      ok: false,
      status: r.status,
      erro_rede: r.erro || '',
      mensagem: r.data ? r.data.mensagem || 'sem itens' : 'sem corpo',
      corpo_bruto: r.corpo_bruto || '',
    })
  }

  const itens = r.data.itens || []
  const conta = { P: 0, V: 0, N: 0, outro: 0 }
  const amostraPorTipo = { P: [], V: [], N: [] }
  const camposDoItem = itens.length ? Object.keys(itens[0]) : []

  for (let i = 0; i < itens.length; i++) {
    const it = itens[i]
    const t = String(it.tipoVariacao || it.tipo || '').toUpperCase()
    if (t === 'P' || t === 'V' || t === 'N') {
      conta[t]++
      if (amostraPorTipo[t].length < 3) {
        amostraPorTipo[t].push({
          id: it.id,
          sku: it.sku,
          descricao: String(it.descricao || it.nome || '').slice(0, 70),
          tem_grade: !!it.grade,
          tem_variacoes: !!it.variacoes,
        })
      }
    } else {
      conta.outro++
    }
  }

  return e.json(200, {
    ok: true,
    total_pagina: itens.length,
    paginacao: r.data.paginacao || null,
    contagem: conta,
    campos_do_item: camposDoItem,
    amostra: amostraPorTipo,
  })
})
