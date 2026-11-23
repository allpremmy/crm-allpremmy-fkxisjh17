// POST /backend/v1/tiny/sync-estoque — atualiza ESTOQUE e PREÇO dos produtos.
//
// POR QUE EXISTE: a rota /tiny/sync exige usuário admin logado (o app usa ela
// pela tela Integrações). Mas o estoque muda todo dia e precisa ser atualizado
// sem alguém clicando. Esta rota faz o mesmo trabalho autorizada pelo PROBE_KEY.
//
// O QUE ATUALIZA:
//   stock        <- estoque do Tiny
//   price        <- preço (promocional se houver, senão o cheio)
//   active       <- false quando o produto sai de linha no Tiny
//
// O QUE NÃO FAZ: não apaga produto, não mexe em no_app (vitrine é decisão do
// dono), não altera foto.
//
// LIMITE: a API do Tiny aceita ~30 leituras/min. Aqui cada página traz 100
// produtos, então o custo é baixo: ~35 páginas para 3.400 SKUs.
routerAdd('POST', '/backend/v1/tiny/sync-estoque', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const crmToken = $secrets.get('TINY_CLIENT_ID') || ''
  const crmSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  let auth = null
  try {
    auth = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    auth = null
  }
  if (!auth || !auth.getString('access_token')) {
    return e.json(200, { ok: false, motivo: 'tiny_nao_conectado' })
  }

  // ---- token: renova se necessário ----
  let access = String(auth.getString('access_token'))
  const exp = auth.getDateTime('expires_at')
  if (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 180000) {
    try {
      const r = $http.send({
        url: 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token',
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body:
          'grant_type=refresh_token&client_id=' +
          encodeURIComponent(crmToken) +
          '&client_secret=' +
          encodeURIComponent(crmSecret) +
          '&refresh_token=' +
          encodeURIComponent(auth.getString('refresh_token')),
        timeout: 30,
      })
      let d = r.json
      if (!d && r.body) {
        const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
        d = JSON.parse(txt)
      }
      if (d && d.access_token) {
        access = String(d.access_token)
        const exp2 = parseInt(d.expires_in, 10) || 14400
        auth.set('access_token', access.slice(0, 4000))
        if (d.refresh_token) auth.set('refresh_token', String(d.refresh_token).slice(0, 4000))
        auth.set(
          'expires_at',
          new DateTime(new Date(Date.now() + (exp2 - 180) * 1000).toISOString()).string(),
        )
        $app.save(auth)
      } else {
        return e.json(200, {
          ok: false,
          motivo: 'token_expirado',
          mensagem: 'O token do Tiny não renovou. Reconecte em Integrações.',
        })
      }
    } catch (err) {
      return e.json(200, { ok: false, motivo: 'refresh_erro', erro: String(err).slice(0, 150) })
    }
  }

  // ---- índice do que temos no banco ----
  const porTiny = {}
  try {
    const lista = $app.findRecordsByFilter('products', '', '', 5000, 0)
    for (let i = 0; i < lista.length; i++) {
      const t = lista[i].getString('tiny_id')
      if (t) porTiny[t] = lista[i]
    }
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 150) })
  }

  // ---- varre o Tiny ----
  const maxPaginas = Math.min(60, Math.max(1, parseInt(q.paginas, 10) || 40))
  let offset = 0
  let paginas = 0
  let lidos = 0
  let atualizados = 0
  let semEstoqueAgora = 0
  let naoAchados = 0
  const erros = []
  const amostra = []
  let parou = false

  while (paginas < maxPaginas && !parou) {
    paginas++
    let r = null
    try {
      r = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos?limit=100&offset=' + offset,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + access, Accept: 'application/json' },
        timeout: 45,
      })
    } catch (err) {
      erros.push('rede: ' + String(err).slice(0, 80))
      break
    }

    const st = r.status !== undefined && r.status !== null ? r.status : r.statusCode
    if (st === 429) {
      erros.push('limite de 30 req/min — continue depois')
      parou = true
      break
    }
    if (st !== 200) {
      erros.push('HTTP ' + st)
      break
    }

    let d = r.json
    if (!d && r.body) {
      try {
        const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
        d = JSON.parse(txt)
      } catch (_) {
        d = null
      }
    }
    if (!d || !d.itens || !d.itens.length) break

    for (let i = 0; i < d.itens.length; i++) {
      const it = d.itens[i]
      const tinyId = String(it.id || '')
      if (!tinyId) continue
      lidos++

      const rec = porTiny[tinyId]
      if (!rec) {
        naoAchados++
        continue
      }

      const est = it.estoque
      const qtd = typeof est === 'object' && est ? Number(est.quantidade) || 0 : Number(est) || 0
      const precos = it.precos || {}
      const promo = Number(precos.precoPromocional) || 0
      const normal = Number(precos.preco) || 0
      const preco = promo > 0 ? promo : normal
      const situacao = String(it.situacao || 'A')

      let mudou = false
      if (Math.abs((rec.getFloat('stock') || 0) - qtd) > 0.001) {
        rec.set('stock', qtd)
        mudou = true
      }
      if (preco > 0 && Math.abs((rec.getFloat('price') || 0) - preco) > 0.001) {
        rec.set('price', preco)
        mudou = true
      }
      if (normal > promo && promo > 0) {
        rec.set('compare_at_price', normal)
      }
      const ativo = situacao === 'A'
      if (rec.getBool('active') !== ativo) {
        rec.set('active', ativo)
        mudou = true
      }
      if (qtd <= 0) semEstoqueAgora++

      if (mudou) {
        try {
          $app.save(rec)
          atualizados++
          if (amostra.length < 5) {
            amostra.push({
              sku: rec.getString('sku'),
              estoque: qtd,
              preco: preco,
            })
          }
        } catch (err) {
          if (erros.length < 5) erros.push(String(err).slice(0, 80))
        }
      }
    }

    offset += d.itens.length
    if (d.itens.length < 100) break
  }

  try {
    $app.logger().info('sync-estoque', 'lidos', String(lidos), 'atualizados', String(atualizados))
  } catch (_) {}

  return e.json(200, {
    ok: true,
    paginas: paginas,
    produtos_lidos_no_tiny: lidos,
    atualizados: atualizados,
    sem_estoque_agora: semEstoqueAgora,
    nao_achados_no_banco: naoAchados,
    erros: erros.slice(0, 5),
    amostra: amostra,
  })
})
