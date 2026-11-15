// ============================================================
// FASE 3 — RECOMPRA E FIDELIDADE no app
// ============================================================
// O cliente não precisa procurar a peça que já comprou. Abre "Minhas compras",
// vê o que levou e repõe com um toque.
//
// Por que importa: dos 3.615 contatos da base, só 3,5% voltaram a comprar. O
// CRM já tem a régua de recompra por WhatsApp (cron crm_recompra); faltava o
// cliente AGIR sozinho, na hora em que a mensagem chega, sem depender de
// alguém responder no zap.
//
// Regras:
//  • Histórico do próprio cliente: só pedido com owner = ele. Pedido de
//    visitante (sem owner) não aparece para ninguém.
//  • Reposição confere ESTOQUE e disponibilidade AGORA — oferecer peça
//    esgotada gera frustração e atendimento manual.
//  • Preço nunca vem do pedido antigo: recalculado no catálogo atual pelo tier
//    de hoje. Quem virou revendedor paga o novo; quem saiu perde o desconto.
//  • Cashback é só leitura. Crédito e débito são do ledger do CRM; o app não
//    escreve saldo.

// GET /backend/v1/app/minhas-compras
routerAdd('GET', '/backend/v1/app/minhas-compras', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre na sua conta para ver suas compras.')

  const MARGEM_MIN = 0.2
  const tier =
    e.auth.getString('tier') === 'revendedor' && e.auth.getBool('tier_approved')
      ? 'revendedor'
      : 'varejo'
  const priceOf = function (r) {
    const cents = Math.round(Number(r.getFloat('price') || 0) * 100)
    if (tier !== 'revendedor') return cents / 100
    const comDesconto = Math.round((cents * 65) / 100)
    const costCents = Math.round(Number(r.getFloat('cost') || 0) * 100)
    if (costCents <= 0) return comDesconto / 100
    const piso = Math.ceil(costCents / (1 - MARGEM_MIN))
    return (comDesconto < piso ? piso : comDesconto) / 100
  }

  const pedidos = $app.findRecordsByFilter('orders', 'owner = {:o}', '-created', 40, 0, {
    o: e.auth.id,
  })

  const lista = []
  const paraRepor = {}
  const ordemRepor = []

  for (let i = 0; i < pedidos.length; i++) {
    const p = pedidos[i]
    const itens = $app.findRecordsByFilter('order_items', 'order = {:p}', '', 60, 0, {
      p: p.id,
    })
    const linhas = []
    for (let k = 0; k < itens.length; k++) {
      const it = itens[k]
      const qtd = it.getInt('qty') || 1
      let prod = null
      try {
        prod = $app.findRecordById('products', it.getString('product'))
      } catch (_) {
        prod = null
      }
      const vivo = prod && prod.getBool('active') && prod.getBool('no_app')
      const temEstoque = prod ? prod.getFloat('stock') >= qtd : false
      const precoAgora = prod ? priceOf(prod) : 0

      linhas.push({
        product_id: prod ? prod.id : '',
        name: it.getString('description') || (prod ? prod.getString('name') : 'Peca'),
        size: it.getString('size') || '',
        qty: qtd,
        pago_unitario: Math.round(it.getFloat('unit_price') * 100) / 100,
        preco_agora: precoAgora,
        image_url: prod ? prod.getString('image_url') || null : null,
        disponivel: !!vivo && temEstoque,
        motivo_indisponivel: !prod
          ? 'saiu do catalogo'
          : !prod.getBool('no_app')
            ? 'saiu da loja'
            : !prod.getBool('active')
              ? 'fora de linha'
              : !temEstoque
                ? 'sem estoque'
                : '',
      })

      if (vivo && temEstoque) {
        const chave = it.getString('product')
        if (!paraRepor[chave]) {
          paraRepor[chave] = {
            product_id: chave,
            name: prod.getString('name'),
            size: it.getString('size') || '',
            qty: 0,
            price: precoAgora,
            image_url: prod.getString('image_url') || null,
            comprado_em: p.getString('placed_at') || p.getString('created'),
          }
          ordemRepor.push(chave)
        }
        paraRepor[chave].qty = Math.min(paraRepor[chave].qty + qtd, 5)
      }
    }

    lista.push({
      code: p.getString('code'),
      when: p.getString('placed_at') || p.getString('created'),
      total: Math.round(p.getFloat('total') * 100) / 100,
      status: p.getString('status'),
      etapa_entrega: p.getString('etapa_entrega'),
      canal: p.getString('channel'),
      itens: linhas,
      pode_repitir: linhas.some(function (l) {
        return l.disponivel
      }),
    })
  }

  // reposição: compra MAIS RECENTE primeiro — o que ele levou semana passada é
  // o que volta a comprar; peça de ano passado é só histórico.
  const reposicao = []
  for (let i = 0; i < ordemRepor.length; i++) reposicao.push(paraRepor[ordemRepor[i]])
  reposicao.sort(function (a, b) {
    return String(b.comprado_em).localeCompare(String(a.comprado_em))
  })

  let cashback = { saldo: 0, ganho: 0, usado: 0 }
  try {
    cashback = {
      saldo: Math.round(e.auth.getFloat('cashback_saldo') * 100) / 100,
      ganho: Math.round(e.auth.getFloat('cashback_total_ganho') * 100) / 100,
      usado: Math.round(e.auth.getFloat('cashback_total_usado') * 100) / 100,
    }
  } catch (_) {}

  let proximaRecompra = ''
  try {
    const contato = $app.findFirstRecordByFilter('contacts', 'phone_digits = {:d}', {
      d: String(e.auth.getString('phone') || '').replace(/\D/g, ''),
    })
    if (contato) proximaRecompra = contato.getString('recompra_next_at') || ''
  } catch (_) {}

  return e.json(200, {
    tier: tier,
    total_pedidos: lista.length,
    pedidos: lista,
    reposicao: reposicao.slice(0, 12),
    cashback: cashback,
    proxima_recompra: proximaRecompra,
  })
})

// POST /backend/v1/app/minhas-compras/repor — devolve itens prontos para a
// sacola. NÃO cria pedido: quem fecha é o checkout, que já valida estoque,
// preço e frete. O comportamento fica igual ao de escolher na mão.
routerAdd('POST', '/backend/v1/app/minhas-compras/repor', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre na sua conta.')

  const body = e.requestInfo().body || {}
  const codigo = String(body.code || '')

  const MARGEM_MIN = 0.2
  const tier =
    e.auth.getString('tier') === 'revendedor' && e.auth.getBool('tier_approved')
      ? 'revendedor'
      : 'varejo'
  const priceOf = function (r) {
    const cents = Math.round(Number(r.getFloat('price') || 0) * 100)
    if (tier !== 'revendedor') return cents / 100
    const comDesconto = Math.round((cents * 65) / 100)
    const costCents = Math.round(Number(r.getFloat('cost') || 0) * 100)
    if (costCents <= 0) return comDesconto / 100
    const piso = Math.ceil(costCents / (1 - MARGEM_MIN))
    return (comDesconto < piso ? piso : comDesconto) / 100
  }

  let pedido = null
  if (codigo) {
    try {
      pedido = $app.findFirstRecordByFilter('orders', 'owner = {:o} && code = {:c}', {
        o: e.auth.id,
        c: codigo,
      })
    } catch (_) {
      pedido = null
    }
    if (!pedido) throw new BadRequestError('Pedido nao encontrado na sua conta.')
  } else {
    const todos = $app.findRecordsByFilter('orders', 'owner = {:o}', '-created', 1, 0, {
      o: e.auth.id,
    })
    pedido = todos.length ? todos[0] : null
  }
  if (!pedido) throw new BadRequestError('Voce ainda nao tem compras para repetir.')

  const itens = $app.findRecordsByFilter('order_items', 'order = {:p}', '', 60, 0, {
    p: pedido.id,
  })

  const sacola = []
  const fora = []
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i]
    const qty = it.getInt('qty') || 1
    let prod = null
    try {
      prod = $app.findRecordById('products', it.getString('product'))
    } catch (_) {
      prod = null
    }
    const pode =
      prod && prod.getBool('active') && prod.getBool('no_app') && prod.getFloat('stock') >= qty
    if (!pode) {
      fora.push({
        name: it.getString('description'),
        size: it.getString('size') || '',
        motivo: !prod
          ? 'saiu do catalogo'
          : !prod.getBool('no_app')
            ? 'saiu da loja'
            : !prod.getBool('active')
              ? 'fora de linha'
              : 'sem estoque suficiente',
      })
      continue
    }
    sacola.push({
      product_id: prod.id,
      name: prod.getString('name'),
      size: it.getString('size') || '',
      qty: qty,
      price: priceOf(prod),
      price_varejo: Math.round(prod.getFloat('price') * 100) / 100,
      image_url: prod.getString('image_url') || null,
      category: prod.getString('category'),
      segment: prod.getString('segment'),
      stock: prod.getFloat('stock'),
      available: true,
    })
  }

  return e.json(200, {
    ok: true,
    pedido: pedido.getString('code'),
    tier: tier,
    itens: sacola,
    fora_de_estoque: fora,
    aviso:
      fora.length > 0
        ? fora.length +
          ' peca' +
          (fora.length > 1 ? 's' : '') +
          ' do pedido anterior nao esta' +
          (fora.length > 1 ? 'o' : '') +
          ' disponivel agora.'
        : '',
  })
})
