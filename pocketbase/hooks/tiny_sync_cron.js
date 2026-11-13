// POST /backend/v1/tiny/sync?t=<TINY_SYNC_SECRET> — dispara a sincronização sem sessão de usuário
// (usado por agendamento/console). Mantém a rota autenticada em tiny_sync_route.js.
routerAdd('POST', '/backend/v1/tiny/sync-cron', (e) => {
  const expected = $secrets.get('TINY_SYNC_SECRET') || ''
  const given = String((e.requestInfo().query || {}).t || '')
  if (!expected || given !== expected) {
    throw new ForbiddenError('Acesso negado.')
  }

  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    throw new BadRequestError('Tiny não conectado. Abra Integrações e conecte o Tiny.')
  }

  let accessToken = authRec.getString('access_token')
  const exp = authRec.getDateTime('expires_at')
  const expired = exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000
  if (expired && authRec.getString('refresh_token')) {
    const r = $http.send({
      url: 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token',
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:
        'grant_type=refresh_token' +
        '&client_id=' +
        encodeURIComponent(clientId) +
        '&client_secret=' +
        encodeURIComponent(clientSecret) +
        '&refresh_token=' +
        encodeURIComponent(authRec.getString('refresh_token')),
      timeout: 30,
    })
    let rd = r.json
    if (!rd) {
      try {
        rd = JSON.parse(new TextDecoder('utf-8').decode(r.body))
      } catch (_) {
        rd = null
      }
    }
    if (!rd || !rd.access_token) {
      const msg = rd && rd.error_description ? String(rd.error_description) : 'refresh falhou'
      authRec.set('last_error', msg.slice(0, 500))
      $app.save(authRec)
      throw new BadRequestError('Conexão com o Tiny expirou. Reconecte em Integrações.')
    }
    accessToken = String(rd.access_token)
    const exp2 = parseInt(rd.expires_in, 10) || 14400
    authRec.set('access_token', accessToken.slice(0, 4000))
    if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
    authRec.set(
      'expires_at',
      new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
    )
    authRec.set('last_refresh_at', new DateTime().string())
    $app.save(authRec)
  }

  const get = function (path) {
    const res = $http.send({
      url: 'https://api.tiny.com.br/public-api/v3' + path,
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      timeout: 60,
    })
    let data = res.json
    if (!data) {
      try {
        data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
      } catch (_) {
        data = null
      }
    }
    return { status: res.statusCode, data: data }
  }

  const seen = {}
  const errors = []
  let totalSeen = 0

  // 1) produtos ativos
  let offset = 0
  let total = 0
  do {
    const r = get('/produtos?situacao=A&limit=100&offset=' + offset)
    if (r.status !== 200 || !r.data || !r.data.itens) {
      const msg = r.data && r.data.mensagem ? String(r.data.mensagem) : 'produtos: HTTP ' + r.status
      errors.push(msg)
      break
    }
    total = (r.data.paginacao && r.data.paginacao.total) || 0
    const itens = r.data.itens
    for (let i = 0; i < itens.length; i++) {
      const p = itens[i]
      if (!p.id) continue
      const key = String(p.id)
      if (!seen[key]) {
        seen[key] = { id: key, name: '', code: '', stock: null, available: null }
        totalSeen++
      }
      const row = seen[key]
      row.name = p.descricao || p.nome || row.name
      row.code = p.sku || row.code
      const precos = p.precos || {}
      const promo = Number(precos.precoPromocional) || 0
      const normal = Number(precos.preco) || 0
      row.price = promo > 0 ? promo : normal
      row.cost = Number(precos.precoCusto) || Number(precos.precoCustoMedio) || 0
      if (p.tipoVariacao === 'V' || p.tipo === 'V') row.variation = p.sku || ''
    }
    offset += itens.length
    if (!itens.length) break
  } while (offset < total && offset < 5000)

  // 2) estoque
  offset = 0
  total = 0
  do {
    const r = get('/estoque?limit=100&offset=' + offset)
    if (r.status !== 200 || !r.data || !r.data.itens) {
      if (r.data && r.data.mensagem) errors.push('estoque: ' + String(r.data.mensagem))
      break
    }
    total = (r.data.paginacao && r.data.paginacao.total) || 0
    const itens = r.data.itens
    for (let i = 0; i < itens.length; i++) {
      const s = itens[i]
      if (!s.idProduto) continue
      const key = String(s.idProduto)
      if (!seen[key]) {
        seen[key] = { id: key, name: '', code: '', stock: null, available: null }
        totalSeen++
      }
      const row = seen[key]
      if (s.nome) row.name = row.name || s.nome
      if (s.sku) row.code = row.code || s.sku
      row.stock = Number(s.saldo) || 0
      row.available = Number(s.disponivel) || 0
    }
    offset += itens.length
    if (!itens.length) break
  } while (offset < total && offset < 5000)

  if (totalSeen === 0) {
    authRec.set('last_error', errors.length ? String(errors[0]).slice(0, 500) : '')
    $app.save(authRec)
    return e.json(200, {
      ok: true,
      mode: 'v3',
      created: 0,
      updated: 0,
      seen: 0,
      message: 'O Tiny não retornou produtos.',
      errors: errors.slice(0, 6),
    })
  }

  const segmentOf = function (name) {
    const s = String(name || '').toLowerCase()
    if (
      s.indexOf('perfum') >= 0 ||
      s.indexOf('fragr') >= 0 ||
      s.indexOf('colon') >= 0 ||
      s.indexOf('deodor') >= 0
    ) {
      return 'perfumaria'
    }
    return 'vestuario'
  }

  const categoryOf = function (name, segment) {
    const n = String(name || '').toLowerCase()
    if (segment === 'perfumaria') return 'perfume'
    if (n.indexOf('camiseta') >= 0 || n.indexOf('baby look') >= 0) return 'camiseta'
    if (n.indexOf('camisa') >= 0) return 'camisa'
    if (
      n.indexOf('bermuda') >= 0 ||
      n.indexOf('short') >= 0 ||
      n.indexOf('cueca') >= 0 ||
      n.indexOf('sunga') >= 0
    ) {
      return 'bermuda'
    }
    if (n.indexOf('calca') >= 0 || n.indexOf('calça') >= 0 || n.indexOf('jeans') >= 0) {
      return 'calca'
    }
    if (
      n.indexOf('jaqueta') >= 0 ||
      n.indexOf('blazer') >= 0 ||
      n.indexOf('casaco') >= 0 ||
      n.indexOf('moletom') >= 0
    ) {
      return 'jaqueta'
    }
    if (n.indexOf('terno') >= 0 || n.indexOf('paleto') >= 0 || n.indexOf('paletó') >= 0) {
      return 'terno'
    }
    if (
      n.indexOf('cinto') >= 0 ||
      n.indexOf('bone') >= 0 ||
      n.indexOf('boné') >= 0 ||
      n.indexOf('carteira') >= 0 ||
      n.indexOf('meia') >= 0 ||
      n.indexOf('gravata') >= 0 ||
      n.indexOf('oculos') >= 0 ||
      n.indexOf('óculos') >= 0
    ) {
      return 'acessorio'
    }
    return 'outro'
  }

  const collection = $app.findCollectionByNameOrId('products')
  const all = $app.findRecordsByFilter('products', '', '', 0, 0)
  const byTinyId = {}
  for (let i = 0; i < all.length; i++) {
    const t = all[i].getString('tiny_id')
    if (t) byTinyId[t] = all[i]
  }
  const nowIso = new DateTime().string()
  let created = 0
  let updated = 0

  for (const key in seen) {
    const row = seen[key]
    try {
      const existing = byTinyId[key]
      const rec = existing || new Record(collection)
      if (!existing) rec.set('tiny_id', key)
      const name = String(row.name || 'Produto ' + key).slice(0, 120)
      rec.set('name', name)
      if (row.code) rec.set('sku', String(row.code).slice(0, 40))
      if (row.stock !== null && row.stock !== undefined) rec.set('stock', row.stock)
      if (row.available !== null && row.available !== undefined) {
        rec.set('tiny_available', row.available)
      }
      if (row.price > 0) rec.set('price', row.price)
      if (row.cost > 0) rec.set('cost', row.cost)
      if (row.variation) rec.set('variation', String(row.variation).slice(0, 120))
      const seg = segmentOf(name)
      rec.set('segment', seg)
      if (!rec.getString('category')) rec.set('category', categoryOf(name, seg))
      rec.set('tiny_api', 'v3')
      if (!existing) rec.set('active', true)
      rec.set('tiny_synced_at', nowIso)
      $app.save(rec)
      byTinyId[key] = rec
      if (existing) updated++
      else created++
    } catch (err) {
      errors.push('produto ' + key + ': ' + String(err && err.message ? err.message : err))
      if (errors.length > 20) break
    }
  }

  try {
    authRec.set('last_error', errors.length ? String(errors[0]).slice(0, 500) : '')
    authRec.set('last_sync', new DateTime().string())
    $app.save(authRec)
  } catch (_) {}

  return e.json(200, {
    ok: true,
    mode: 'v3',
    created: created,
    updated: updated,
    seen: totalSeen,
    errors: errors.slice(0, 6),
  })
})
