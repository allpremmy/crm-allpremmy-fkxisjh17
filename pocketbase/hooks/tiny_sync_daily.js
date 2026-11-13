// Sincronização automática do catálogo com o Tiny, uma vez por dia.
// Roda de madrugada (03:20 UTC ≈ 00:20 de Brasília), quando a API está livre.
// Reaproveita a mesma lógica de tiny_sync_cron.js, sem depender de sessão.
cronAdd('tiny_sync_diario', '20 3 * * *', () => {
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    $app.logger().info('tiny diario', 'motivo', 'sem conexao')
    return
  }

  let accessToken = authRec.getString('access_token')
  const exp = authRec.getDateTime('expires_at')
  const expired = exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 300000
  if (expired && authRec.getString('refresh_token')) {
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
      if (!rd) {
        rd = JSON.parse(new TextDecoder('utf-8').decode(r.body))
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
        authRec.set('last_refresh_at', new DateTime().string())
        $app.save(authRec)
      } else {
        authRec.set('last_error', 'refresh falhou no cron diário')
        $app.save(authRec)
        return
      }
    } catch (err) {
      $app
        .logger()
        .error('tiny diario refresh', 'err', String(err && err.message ? err.message : err))
      return
    }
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
    if (n.indexOf('calca') >= 0 || n.indexOf('calça') >= 0 || n.indexOf('jeans') >= 0)
      return 'calca'
    if (
      n.indexOf('jaqueta') >= 0 ||
      n.indexOf('blazer') >= 0 ||
      n.indexOf('casaco') >= 0 ||
      n.indexOf('moletom') >= 0
    ) {
      return 'jaqueta'
    }
    if (n.indexOf('terno') >= 0 || n.indexOf('paleto') >= 0 || n.indexOf('paletó') >= 0)
      return 'terno'
    if (
      n.indexOf('cinto') >= 0 ||
      n.indexOf('bone') >= 0 ||
      n.indexOf('boné') >= 0 ||
      n.indexOf('carteira') >= 0 ||
      n.indexOf('meia') >= 0 ||
      n.indexOf('gravata') >= 0
    ) {
      return 'acessorio'
    }
    return 'outro'
  }

  const seen = {}
  let totalSeen = 0
  const errors = []

  // estoque
  let offset = 0
  let total = 0
  do {
    const r = get('/estoque?limit=100&offset=' + offset)
    if (r.status !== 200 || !r.data || !r.data.itens) {
      errors.push('estoque HTTP ' + r.status)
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

  // preço e custo
  offset = 0
  total = 0
  do {
    const r = get('/produtos?situacao=A&limit=100&offset=' + offset)
    if (r.status !== 200 || !r.data || !r.data.itens) {
      errors.push('produtos HTTP ' + r.status)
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
    }
    offset += itens.length
    if (!itens.length) break
  } while (offset < total && offset < 5000)

  if (totalSeen === 0) {
    authRec.set('last_error', errors.length ? errors[0].slice(0, 500) : 'sync diária sem itens')
    $app.save(authRec)
    return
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
      errors.push(String(err && err.message ? err.message : err))
      if (errors.length > 20) break
    }
  }

  try {
    authRec.set('last_sync', new DateTime().string())
    authRec.set('last_error', errors.length ? String(errors[0]).slice(0, 500) : '')
    $app.save(authRec)
  } catch (_) {}

  $app
    .logger()
    .info(
      'tiny sync diario',
      'created',
      String(created),
      'updated',
      String(updated),
      'errors',
      String(errors.length),
    )
})
