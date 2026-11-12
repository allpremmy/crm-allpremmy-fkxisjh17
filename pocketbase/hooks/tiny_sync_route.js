// POST /backend/v1/tiny/sync — importa produtos, preços e estoque do Tiny (ERP) para o catálogo
routerAdd(
  'POST',
  '/backend/v1/tiny/sync',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faça login para sincronizar.')
    if (e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('Apenas administradores podem sincronizar o catálogo.')
    }

    const token = $secrets.get('TINY_API_TOKEN')
    if (!token) {
      throw new BadRequestError(
        'Token do Tiny não configurado. Gere o token em Tiny → Extensões → API e salve como TINY_API_TOKEN.',
      )
    }

    const pumps = function (path, params) {
      const parts = ['token=' + encodeURIComponent(token), 'formato=json']
      for (const k in params) {
        if (params[k] !== '' && params[k] !== null && params[k] !== undefined) {
          parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
        }
      }
      const res = $http.send({
        url: 'https://api.tiny.com.br/api2/' + path,
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: parts.join('&'),
        timeout: 60,
      })
      let data = null
      try {
        data = res.json
      } catch (err) {
        data = null
      }
      if (!data) {
        try {
          data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
        } catch (err2) {
          data = null
        }
      }
      return data
    }

    const num = function (v) {
      const n = parseFloat(String(v === undefined || v === null ? '' : v).replace(',', '.'))
      return isNaN(n) ? 0 : n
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

    const body = e.requestInfo().body || {}
    const days = Math.min(3650, Math.max(1, parseInt(body.days, 10) || 365))
    const since = new Date(Date.now() - days * 86400000)
    const pad2 = function (n) {
      return (n < 10 ? '0' : '') + n
    }
    const dataAlteracao =
      pad2(since.getDate()) +
      '/' +
      pad2(since.getMonth() + 1) +
      '/' +
      since.getFullYear() +
      ' 00:00:00'

    const seen = {}
    const errors = []
    let totalSeen = 0

    // 1) estoque (saldo por produto, com nome e código)
    let page = 1
    let totalPages = 1
    do {
      const data = pumps('lista.atualizacoes.estoque', {
        dataAlteracao: dataAlteracao,
        pagina: page,
      })
      const ret = data ? data.retorno : null
      if (!ret || ret.status !== 'OK') {
        const msg =
          ret && ret.erros && ret.erros.length
            ? ret.erros[0].erro
            : 'consulta de estoque sem resposta'
        if (String(msg).indexOf('retornou registros') < 0) errors.push('estoque: ' + msg)
        break
      }
      const list = ret.produtos || []
      for (let i = 0; i < list.length; i++) {
        const p = list[i].produto || {}
        if (!p.id) continue
        const key = String(p.id)
        if (!seen[key]) {
          seen[key] = { id: key, name: '', code: '', stock: null }
          totalSeen++
        }
        seen[key].name = p.nome || seen[key].name
        seen[key].code = p.codigo || seen[key].code
        if (p.saldo !== undefined && p.saldo !== null) seen[key].stock = num(p.saldo)
        if (p.tipo_variacao === 'V') seen[key].variation = p.nome || ''
      }
      totalPages = parseInt(ret.numero_paginas, 10) || 1
      page++
    } while (page <= totalPages && page <= 100)

    // 2) produtos ativos (preço, custo, nome quando falta)
    let ppage = 1
    let ppages = 1
    do {
      const data = pumps('produtos.pesquisa.php', { pesquisa: '', situacao: 'A', pagina: ppage })
      const ret = data ? data.retorno : null
      if (!ret || ret.status !== 'OK') break
      const list = ret.produtos || []
      for (let i = 0; i < list.length; i++) {
        const p = list[i].produto || {}
        if (!p.id) continue
        const key = String(p.id)
        if (!seen[key]) {
          seen[key] = { id: key, name: '', code: '', stock: null }
          totalSeen++
        }
        const row = seen[key]
        row.name = p.nome || row.name
        row.code = p.codigo || row.code
        row.price = num(p.preco_promocional) || num(p.preco) || 0
        row.cost = num(p.preco_custo) || num(p.preco_custo_medio) || 0
        if (p.tipoVariacao === 'V') row.variation = p.nome || ''
      }
      ppages = parseInt(ret.numero_paginas, 10) || 1
      ppage++
    } while (ppage <= ppages && ppage <= 100)

    if (totalSeen === 0) {
      return e.json(200, {
        ok: true,
        created: 0,
        updated: 0,
        seen: 0,
        message: 'O Tiny não retornou produtos no período.',
        errors: errors,
      })
    }

    // 3) grava no catálogo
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
        if (row.stock !== null) rec.set('stock', row.stock)
        if (row.price > 0) rec.set('price', row.price)
        if (row.cost > 0) rec.set('cost', row.cost)
        if (row.variation) rec.set('variation', String(row.variation).slice(0, 120))
        rec.set('segment', segmentOf(name))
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

    $app
      .logger()
      .info(
        'tiny sync',
        'created',
        String(created),
        'updated',
        String(updated),
        'errors',
        String(errors.length),
      )

    return e.json(200, {
      ok: true,
      created: created,
      updated: updated,
      seen: totalSeen,
      days: days,
      errors: errors.slice(0, 8),
    })
  },
  $apis.requireAuth(),
)
