// POST /backend/v1/crm/importar-itens — traz os ITENS de cada pedido do Tiny.
//
// POR QUE: GET /pedidos traz so o total. Para saber QUAL peca foi vendida (e
// portanto custo, margem, categoria e mix) e preciso GET /pedidos/{id}, uma
// leitura por pedido. Com 336 pedidos e limite de 30 leituras/minuto no Tiny,
// isso e uma operacao de ~11 minutos: precisa rodar em lotes.
//
// COMO FUNCIONA: a rota processa N pedidos por chamada (default 25) e devolve
// quantos faltam. O agente chama de novo ate zerar. Idempotente: pedido que ja
// tem itens e pulado.
//
// O QUE GRAVA em order_items:
//   order, product (casando por tiny_id do produto), description, qty,
//   unit_price, size (do nome do produto), tiny_produto_id,
//   custo_unitario_venda e custo_total (congelados na venda)
//
// O custo vem de products.cost (custo de HOJE) — e a unica fonte disponivel.
// Isso fica registrado em custo_origem para o relatorio poder avisar.
//
// SOMENTE LEITURA no Tiny.
routerAdd('POST', '/backend/v1/crm/importar-itens', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const LOTE = Math.max(1, Math.min(40, parseInt(body.lote, 10) || 25))

  // ---- token ----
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

  // ---- quais pedidos ainda nao tem itens ----
  let pedidos = []
  try {
    pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 20000, 0)
  } catch (_) {
    pedidos = []
  }

  const comItens = {}
  try {
    const itens = $app.findRecordsByFilter('order_items', '', '', 30000, 0)
    for (let i = 0; i < itens.length; i++) {
      const oid = itens[i].getString('order')
      if (oid) comItens[oid] = true
    }
  } catch (_) {}

  const pendentes = []
  for (let i = 0; i < pedidos.length; i++) {
    const p = pedidos[i]
    if (!p.getString('tiny_id')) continue
    if (comItens[p.id]) continue
    pendentes.push(p)
  }

  if (!pendentes.length) {
    return e.json(200, {
      ok: true,
      concluido: true,
      processados: 0,
      faltam: 0,
      mensagem: 'Todos os pedidos ja tem itens.',
    })
  }

  // ---- mapa de produtos por tiny_id (para casar o item com o catalogo) ----
  const prodPorTiny = {}
  try {
    const prods = $app.findRecordsByFilter('products', '', '', 10000, 0)
    for (let i = 0; i < prods.length; i++) {
      const t = prods[i].getString('tiny_id')
      if (t) prodPorTiny[t] = prods[i]
    }
  } catch (_) {}

  const colItens = $app.findCollectionByNameOrId('order_items')
  let processados = 0
  let itensCriados = 0
  let pedidosSemItem = 0
  let comCusto = 0
  let semProduto = 0
  const erros = []

  for (let i = 0; i < pendentes.length && processados < LOTE; i++) {
    const pedido = pendentes[i]
    const tinyId = pedido.getString('tiny_id')
    try {
      const r = ler('/pedidos/' + tinyId)
      if (r.status === 429) {
        erros.push('limite do Tiny atingido — pare e continue depois')
        break
      }
      if (r.status !== 200 || !r.d) {
        erros.push('pedido ' + pedido.getString('numero_tiny') + ': HTTP ' + r.status)
        processados++
        continue
      }

      const d = r.d
      const lista = Array.isArray(d.itens) ? d.itens : []
      if (!lista.length) {
        pedidosSemItem++
        // marca como processado criando nada; na proxima rodada ele volta,
        // mas o teto de lotes evita loop infinito
        processados++
        continue
      }

      for (let j = 0; j < lista.length; j++) {
        const it = lista[j]
        try {
          const rec = new Record(colItens)
          rec.set('order', pedido.id)

          // produto: casa pelo id do Tiny dentro do item
          const pidTiny =
            (it.produto && it.produto.id ? String(it.produto.id) : '') ||
            (it.idProduto ? String(it.idProduto) : '')
          let prod = pidTiny ? prodPorTiny[pidTiny] : null
          if (prod) {
            rec.set('product', prod.id)
            rec.set('tiny_produto_id', pidTiny)
            const custo = prod.getFloat('cost') || 0
            if (custo > 0) {
              const qtd = parseInt(it.quantidade, 10) || 1
              rec.set('custo_unitario_venda', custo)
              rec.set('custo_total', Math.round(custo * qtd * 100) / 100)
              rec.set('custo_origem', 'products_cost')
              comCusto++
            }
          } else {
            semProduto++
            if (pidTiny) rec.set('tiny_produto_id', pidTiny)
          }

          const nome =
            (it.produto && (it.produto.descricao || it.produto.nome)) ||
            (it.descricao ? it.descricao : '') ||
            'Item'
          rec.set('description', String(nome).slice(0, 200))
          rec.set('qty', parseInt(it.quantidade, 10) || 1)
          const valor = Number(it.valorUnitario) || 0
          rec.set('unit_price', Math.round(valor * 100) / 100)

          // tamanho: extrai do nome do produto quando existir.
          // A grade do campo aceita 36 a 56 (numeracao) e PP..G3 (letra).
          // Numeros fora dessa faixa — como 10 e 12 de tamanho infantil que
          // apareceram no catalogo — NAO entram: gravar quebrava o item e
          // perdia a venda inteira. Melhor item sem tamanho que item perdido.
          const m = /[-–]\s*(\d{2})\s*$/.exec(String(nome))
          if (m) {
            const n = parseInt(m[1], 10)
            if (n >= 36 && n <= 56) rec.set('size', m[1])
          }

          $app.save(rec)
          itensCriados++
        } catch (err) {
          erros.push('item ' + j + ': ' + String(err).slice(0, 80))
        }
      }
      processados++
    } catch (err) {
      erros.push('pedido ' + tinyId + ': ' + String(err).slice(0, 80))
      processados++
    }
  }

  const faltam = pendentes.length - processados

  try {
    $app
      .logger()
      .info(
        'importar itens',
        'processados',
        String(processados),
        'itens',
        String(itensCriados),
        'faltam',
        String(faltam),
      )
  } catch (_) {}

  return e.json(200, {
    ok: true,
    concluido: faltam <= 0,
    processados: processados,
    itens_criados: itensCriados,
    pedidos_sem_item: pedidosSemItem,
    itens_com_custo: comCusto,
    itens_sem_produto: semProduto,
    faltam: faltam,
    lote: LOTE,
    erros: erros.slice(0, 8),
  })
})
