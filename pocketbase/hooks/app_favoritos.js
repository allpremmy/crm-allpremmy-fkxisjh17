// LISTA DE DESEJOS — 3 rotas do app.
//
//   GET    /backend/v1/app/favoritos            -> lista do usuário logado
//   POST   /backend/v1/app/favoritos            -> adiciona { product_id, size? }
//   DELETE /backend/v1/app/favoritos/{product_id} -> remove
//
// Decisão de projeto: a lista devolve o produto VIVO (preço, estoque, foto),
// não uma cópia do preço no momento do favorito. Motivo: um revendedor
// aprovado vê 35% a menos; se o preço ficasse congelado no favorito, ele
// abriria a lista e veria o valor de varejo. O contrário também vale: produto
// que saiu do app não deve aparecer como se ainda vendesse.
//
// Visitante (sem login) não tem lista: o app mostra a tela pedindo login.
// Guardar favorito em memória do aparelho seria pior — some na troca de
// celular e não serve para mandar oferta depois.
routerAdd('GET', '/backend/v1/app/favoritos', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre na sua conta para ver os favoritos.')

  // ORDENAÇÃO: `created` não existe nesta coleção (o PocketBase só cria os
  // campos autodate quando a coleção é declarada com eles), e ordenar por ele
  // derrubava a rota com "invalid sort field". `-id` mantém a ordem de inclusão.
  const minhas = $app.findRecordsByFilter('wishlist', 'owner = {:o}', '-id', 300, 0, {
    o: e.auth.id,
  })

  // preço pelo tier de quem está pedindo (mesma regra do catálogo)
  const tier =
    e.auth.getString('tier') === 'revendedor' && e.auth.getBool('tier_approved')
      ? 'revendedor'
      : 'varejo'
  const MARGEM_MIN = 0.2
  const priceOf = function (base, cost) {
    const cents = Math.round(Number(base || 0) * 100)
    if (tier !== 'revendedor') return cents / 100
    const comDesconto = Math.round((cents * 65) / 100)
    const costCents = Math.round(Number(cost || 0) * 100)
    if (costCents <= 0) return comDesconto / 100
    const piso = Math.ceil(costCents / (1 - MARGEM_MIN))
    return (comDesconto < piso ? piso : comDesconto) / 100
  }

  const itens = []
  let saiuDoApp = 0
  for (let i = 0; i < minhas.length; i++) {
    const w = minhas[i]
    let p = null
    try {
      p = $app.findRecordById('products', w.getString('product'))
    } catch (_) {
      p = null
    }
    if (!p || !p.getBool('active') || !p.getBool('no_app')) {
      saiuDoApp++
      continue
    }
    const base = p.getFloat('price')
    const cost = p.getFloat('cost')
    const stock = p.getFloat('stock')
    itens.push({
      id: w.id,
      product_id: p.id,
      size: w.getString('size') || '',
      name: p.getString('name'),
      category: p.getString('category'),
      segment: p.getString('segment'),
      price: priceOf(base, cost),
      price_varejo: Math.round(base * 100) / 100,
      image_url: p.getString('image_url') || null,
      stock: stock,
      available: stock > 0,
      sizes: p.getStringSlice('sizes'),
      added_at: w.getString('created'),
    })
  }

  return e.json(200, {
    tier: tier,
    total: itens.length,
    itens: itens,
    // transparência: o cliente merece saber que o item saiu da loja, em vez de
    // simplesmente desaparecer da lista dele
    indisponiveis: saiuDoApp,
  })
})

routerAdd('POST', '/backend/v1/app/favoritos', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre na sua conta para salvar favoritos.')

  const body = e.requestInfo().body || {}
  const productId = String(body.product_id || '')
  if (!productId) throw new BadRequestError('Informe o produto.')

  let p = null
  try {
    p = $app.findRecordById('products', productId)
  } catch (_) {
    throw new BadRequestError('Produto não encontrado.')
  }
  if (!p.getBool('no_app')) throw new BadRequestError('Produto indisponível na loja.')

  // já está na lista? devolve o que existe (idempotente: o app pode mandar
  // duas vezes por toque duplo e não deve dar erro)
  let existente = null
  try {
    existente = $app.findFirstRecordByFilter('wishlist', 'owner = {:o} && product = {:p}', {
      o: e.auth.id,
      p: productId,
    })
  } catch (_) {
    existente = null
  }
  if (existente) {
    return e.json(200, { ok: true, ja_estava: true, id: existente.id })
  }

  const col = $app.findCollectionByNameOrId('wishlist')
  const r = new Record(col)
  r.set('owner', e.auth.id)
  r.set('product', productId)
  if (body.size) r.set('size', String(body.size).slice(0, 10))
  r.set('product_name', p.getString('name').slice(0, 140))
  r.set('image_url', p.getString('image_url') || '')
  $app.save(r)

  return e.json(201, { ok: true, id: r.id })
})

routerAdd('DELETE', '/backend/v1/app/favoritos/{product_id}', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre na sua conta.')
  const productId = String(e.request.pathValue('product_id') || '')
  let w = null
  try {
    w = $app.findFirstRecordByFilter('wishlist', 'owner = {:o} && product = {:p}', {
      o: e.auth.id,
      p: productId,
    })
  } catch (_) {
    w = null
  }
  if (w) $app.delete(w)
  return e.json(200, { ok: true, removido: !!w })
})
