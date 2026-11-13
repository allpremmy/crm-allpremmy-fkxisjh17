// POST /backend/v1/tiny/sync — importa produtos, preços e estoque do Tiny.
// Fala a API v3 (OAuth, preferida) e cai para a v2 (token fixo) se não houver
// conexão v3. Grava em products e vincula por tiny_id, sem duplicar.
routerAdd(
  'POST',
  '/backend/v1/tiny/sync',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faça login para sincronizar.')
    if (e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('Apenas administradores podem sincronizar o catálogo.')
    }

    const v2Token = $secrets.get('TINY_API_TOKEN') || ''
    const clientId = $secrets.get('TINY_CLIENT_ID') || ''
    const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

    // ---- descobre o modo: v3 se houver conexão salva, senão v2 ----
    let authRec = null
    try {
      authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
    } catch (_) {
      authRec = null
    }

    let mode = ''
    let accessToken = ''
    if (authRec && authRec.getString('access_token') && clientId && clientSecret) {
      mode = 'v3'
      accessToken = authRec.getString('access_token')

      // renova se estiver perto de expirar
      const exp = authRec.getDateTime('expires_at')
      const soon = exp && !exp.isZero() && exp.unix() * 1000 < Date.now()
      if (soon && authRec.getString('refresh_token')) {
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
        if (rd && rd.access_token) {
          accessToken = String(rd.access_token)
          const exp2 = parseInt(rd.expires_in, 10) || 14400
          authRec.set('access_token', accessToken.slice(0, 4000))
          if (rd.refresh_token)
            authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
          authRec.set(
            'expires_at',
            new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
          )
          authRec.set('last_refresh_at', new DateTime().string())
          $app.save(authRec)
        } else {
          const msg = rd && rd.error_description ? String(rd.error_description) : 'refresh falhou'
          authRec.set('last_error', msg.slice(0, 500))
          $app.save(authRec)
          throw new BadRequestError(
            'A conexão com o Tiny expirou. Abra Integrações e clique em "Conectar Tiny" de novo.',
          )
        }
      }
    } else if (v2Token) {
      mode = 'v2'
    } else {
      throw new BadRequestError(
        'Tiny não conectado. Use "Conectar Tiny" (API v3) ou salve o token da API v2.',
      )
    }

    // ---- coleta os produtos ----
    const seen = {}
    const errors = []
    let totalSeen = 0

    // ===================== API v3 =====================
    if (mode === 'v3') {
      const get = function (path) {
        const res = $http.send({
          url: 'https://api.tiny.com.br/public-api/v3' + path,
          method: 'GET',
          headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
          timeout: 60,
        })
        let data = res.json
        if (!data && res.body) {
          try {
            // res.body pode vir como string ou como ArrayBuffer: tratar os dois
            const txt =
              typeof res.body === 'string' ? res.body : new TextDecoder('utf-8').decode(res.body)
            data = JSON.parse(txt)
          } catch (_) {
            data = null
          }
        }
        return { status: res.status, data: data }
      }

      // 1) produtos ativos (nome, sku, preço, custo, variação)
      let offset = 0
      let total = 0
      do {
        const r = get('/produtos?situacao=A&limit=100&offset=' + offset)
        if (r.status !== 200 || !r.data || !r.data.itens) {
          const msg =
            r.data && r.data.mensagem ? String(r.data.mensagem) : 'produtos: HTTP ' + r.status
          errors.push(msg)
          if (r.status === 401) {
            try {
              authRec.set('last_error', 'Token recusado (401). Reconecte o Tiny.')
              $app.save(authRec)
            } catch (_) {}
          }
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

      // 2) estoque (saldo e disponível)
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
    }

    // ===================== API v2 =====================
    if (mode === 'v2') {
      const pumps = function (path, params) {
        const parts = ['token=' + encodeURIComponent(v2Token), 'formato=json']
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
        } catch (_) {
          data = null
        }
        if (!data) {
          try {
            data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
          } catch (_) {
            data = null
          }
        }
        return data
      }
      const num = function (v) {
        const n = parseFloat(String(v === undefined || v === null ? '' : v).replace(',', '.'))
        return isNaN(n) ? 0 : n
      }

      const pad2 = function (n) {
        return (n < 10 ? '0' : '') + n
      }
      const since = new Date(Date.now() - 365 * 86400000)
      const dataAlteracao =
        pad2(since.getDate()) +
        '/' +
        pad2(since.getMonth() + 1) +
        '/' +
        since.getFullYear() +
        ' 00:00:00'

      let page = 1
      let pages = 1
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
            seen[key] = { id: key, name: '', code: '', stock: null, available: null }
            totalSeen++
          }
          seen[key].name = p.nome || seen[key].name
          seen[key].code = p.codigo || seen[key].code
          if (p.saldo !== undefined && p.saldo !== null) seen[key].stock = num(p.saldo)
          if (p.tipo_variacao === 'V') seen[key].variation = p.nome || ''
        }
        pages = parseInt(ret.numero_paginas, 10) || 1
        page++
      } while (page <= pages && page <= 100)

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
            seen[key] = { id: key, name: '', code: '', stock: null, available: null }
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
    }

    if (totalSeen === 0) {
      try {
        authRec.set('last_error', errors.length ? String(errors[0]).slice(0, 500) : '')
        $app.save(authRec)
      } catch (_) {}
      return e.json(200, {
        ok: true,
        mode: mode,
        created: 0,
        updated: 0,
        seen: 0,
        message: 'O Tiny não retornou produtos.',
        errors: errors.slice(0, 6),
      })
    }

    // ---- grava no catálogo ----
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
        rec.set('segment', segmentOf(name))
        rec.set('tiny_api', mode)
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

    // limpa o último erro se deu tudo certo
    if (authRec) {
      try {
        authRec.set('last_error', errors.length ? String(errors[0]).slice(0, 500) : '')
        $app.save(authRec)
      } catch (_) {}
    }

    $app
      .logger()
      .info(
        'tiny sync',
        'mode',
        mode,
        'created',
        String(created),
        'updated',
        String(updated),
        'errors',
        String(errors.length),
      )

    return e.json(200, {
      ok: true,
      mode: mode,
      created: created,
      updated: updated,
      seen: totalSeen,
      errors: errors.slice(0, 6),
    })
  },
  $apis.requireAuth(),
)
