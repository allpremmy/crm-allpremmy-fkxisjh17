// POST /backend/v1/app/pedidos — fecha o pedido do app.
// O preço unitário NUNCA vem do app: é recalculado aqui a partir do catálogo e
// do tier do cliente. O app manda apenas produto, tamanho e quantidade.
routerAdd('POST', '/backend/v1/app/pedidos', (e) => {
  const body = e.requestInfo().body || {}

  // ---- perfil e tier (token é opcional: compra sem login cai em varejo) ----
  let tier = 'varejo'
  let userRec = null
  const auth = e.request.header.get('Authorization') || ''
  if (auth.indexOf('Bearer ') === 0) {
    try {
      userRec = $app.findAuthRecordByToken(auth.slice(7))
      if (
        userRec &&
        userRec.getString('tier') === 'revendedor' &&
        userRec.getBool('tier_approved')
      ) {
        tier = 'revendedor'
      }
    } catch (_) {
      userRec = null
    }
  }

  const customer = body.customer || {}
  const items = body.items || []
  const payment = body.payment || {}

  const name = String(customer.name || '').trim()
  const phone = String(customer.phone || '').trim()
  const email = String(customer.email || '').trim()
  const doc = String(customer.doc || '').trim()
  if (name.length < 3) throw new BadRequestError('Informe o nome do cliente.')
  if (phone.replace(/\D/g, '').length < 10) throw new BadRequestError('Informe um WhatsApp válido.')
  if (!Array.isArray(items) || items.length === 0) {
    throw new BadRequestError('O pedido está vazio.')
  }
  if (items.length > 50) throw new BadRequestError('Pedido acima do limite de 50 itens.')

  const method = String(payment.method || 'pix')
  let installments = parseInt(payment.installments, 10) || 1
  if (method !== 'credito') installments = 1
  if (installments > 3) {
    throw new BadRequestError('Parcelamento em até 3x sem juros.')
  }
  if (installments < 1) installments = 1

  // ---- recalcula cada linha a partir do catálogo ----
  const priceOf = function (base) {
    const cents = Math.round(Number(base || 0) * 100)
    if (tier === 'revendedor') return Math.round((cents * 65) / 100) / 100
    return cents / 100
  }

  const lines = []
  let totalCents = 0
  let pieces = 0
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    const productId = String(it.product_id || '')
    const qty = parseInt(it.qty, 10) || 0
    if (!productId) throw new BadRequestError('Item sem produto.')
    if (qty < 1 || qty > 200) throw new BadRequestError('Quantidade inválida no pedido.')

    let p = null
    try {
      p = $app.findRecordById('products', productId)
    } catch (err) {
      throw new BadRequestError('Produto indisponível no catálogo.')
    }
    if (!p.getBool('active')) {
      throw new BadRequestError('Produto fora de linha: ' + p.getString('name'))
    }

    const stock = p.getFloat('stock')
    if (stock < qty) {
      throw new BadRequestError('Estoque insuficiente para ' + p.getString('name') + '.')
    }
    const sizes = p.getStringSlice('sizes')
    const size = String(it.size || '')
    if (sizes.length > 0 && size && sizes.indexOf(size) < 0) {
      throw new BadRequestError('Tamanho inválido para ' + p.getString('name') + '.')
    }
    if (sizes.length > 0 && !size) {
      throw new BadRequestError('Escolha o tamanho de ' + p.getString('name') + '.')
    }

    const unitCents = Math.round(priceOf(p.getFloat('price')) * 100)
    totalCents += unitCents * qty
    pieces += qty
    lines.push({
      product: p,
      size: size,
      qty: qty,
      unit: unitCents / 100,
      cost: p.getFloat('cost'),
    })
  }

  // ---- atacado só com revendedor aprovado; para os demais é varejo ----
  const segmento = tier === 'revendedor' ? 'atacado' : 'varejo'

  // ---- contato: reusa pelo telefone, senão cria ----
  const digits = phone.replace(/\D/g, '')
  let contact = null
  try {
    contact = $app.findFirstRecordByFilter('contacts', 'phone_digits = {:d}', { d: digits })
  } catch (_) {
    contact = null
  }
  if (!contact) {
    const col = $app.findCollectionByNameOrId('contacts')
    contact = new Record(col)
    contact.set('name', name.slice(0, 120))
    contact.set('phone', phone.slice(0, 30))
    contact.set('phone_digits', digits)
    if (email) contact.set('email', email)
    if (doc) contact.set('doc', doc.slice(0, 30))
    contact.set('kind', tier === 'revendedor' ? 'loja_revenda' : 'pessoa_fisica')
    contact.set('source', 'app')
    contact.set('city', String(customer.city || '').slice(0, 80))
    contact.set(
      'state',
      String(customer.state || '')
        .toUpperCase()
        .slice(0, 2),
    )
    if (userRec) contact.set('owner', userRec.id)
    $app.save(contact)
  } else if (!contact.getString('city') && customer.city) {
    contact.set('city', String(customer.city).slice(0, 80))
    contact.set(
      'state',
      String(customer.state || '')
        .toUpperCase()
        .slice(0, 2),
    )
    $app.save(contact)
  }

  // ---- oportunidade no funil, canal app ----
  const dealCol = $app.findCollectionByNameOrId('deals')
  const deal = new Record(dealCol)
  deal.set('title', ('App · ' + (tier === 'revendedor' ? 'atacado · ' : '') + name).slice(0, 140))
  deal.set('contact', contact.id)
  deal.set('stage', 'ganho')
  deal.set('channel', 'app')
  deal.set('value', totalCents / 100)
  deal.set(
    'segment',
    lines[0].product.getString('segment') === 'perfumaria' ? 'perfumaria' : 'vestuario',
  )
  deal.set('closed_at', new DateTime().string())
  if (userRec) deal.set('owner', userRec.id)
  $app.save(deal)

  // ---- pedido ----
  const orderCol = $app.findCollectionByNameOrId('orders')
  const order = new Record(orderCol)
  const code =
    'PED-' +
    new DateTime().string().replace(/\D/g, '').slice(2, 8) +
    '-' +
    $security.randomString(4).toUpperCase()
  order.set('code', code)
  order.set('contact', contact.id)
  order.set('deal', deal.id)
  order.set('status', 'rascunho')
  order.set('channel', 'app')
  order.set('segmento', segmento)
  order.set('total', totalCents / 100)
  order.set('discount', 0)
  order.set('placed_at', new DateTime().string())
  order.set('parcelas', installments)
  order.set('status_financeiro', 'pendente')
  const addr = []
  if (customer.street) {
    addr.push(String(customer.street) + ', ' + String(customer.number || 's/n'))
    if (customer.city) {
      addr.push(String(customer.city) + '/' + String(customer.state || '').toUpperCase())
    }
    if (customer.cep) addr.push('CEP ' + String(customer.cep))
  }
  addr.push('Pagamento: ' + method + (installments > 1 ? ' em ' + installments + 'x' : ''))
  addr.push('Tier: ' + tier)
  order.set('notes', addr.join(' · ').slice(0, 4000))
  if (userRec) order.set('owner', userRec.id)
  $app.save(order)

  // ---- itens ----
  const itemCol = $app.findCollectionByNameOrId('order_items')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const oi = new Record(itemCol)
    oi.set('order', order.id)
    oi.set('product', l.product.id)
    oi.set('description', l.product.getString('name').slice(0, 200))
    oi.set('qty', l.qty)
    if (l.size) oi.set('size', l.size)
    oi.set('unit_price', l.unit)
    // custo congelado no momento da venda: mudar products.cost depois não
    // reescreve a margem do passado
    if (l.cost > 0) {
      oi.set('custo_unitario_venda', l.cost)
      oi.set('custo_total', (Math.round(l.cost * 100) * l.qty) / 100)
      oi.set('custo_origem', 'products_cost')
    }
    if (userRec) oi.set('owner', userRec.id)
    $app.save(oi)
  }

  // ---- pagamento: Mercado Pago ainda não configurado ----
  const mpToken = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''
  return e.json(201, {
    id: order.id,
    code: code,
    total: totalCents / 100,
    tier: tier,
    segmento: segmento,
    pieces: pieces,
    installments: installments,
    payment: {
      method: method,
      status: mpToken ? 'a_iniciar' : 'pending_integration',
      note: mpToken
        ? 'Pedido criado. A cobrança no Mercado Pago é iniciada em seguida.'
        : 'Pedido registrado. O gateway Mercado Pago ainda não está configurado (falta MERCADO_PAGO_ACCESS_TOKEN).',
    },
  })
})
