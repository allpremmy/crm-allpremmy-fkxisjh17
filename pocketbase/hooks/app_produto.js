// GET /backend/v1/app/produtos/{id} — ficha do produto com o preço do tier.
routerAdd('GET', '/backend/v1/app/produtos/{id}', (e) => {
  const id = e.request.pathValue('id')

  let tier = 'varejo'
  const auth = e.request.header.get('Authorization') || ''
  if (auth.indexOf('Bearer ') === 0) {
    try {
      const u = $app.findAuthRecordByToken(auth.slice(7))
      if (u && u.getString('tier') === 'revendedor' && u.getBool('tier_approved')) {
        tier = 'revendedor'
      }
    } catch (_) {
      tier = 'varejo'
    }
  }

  const priceOf = function (base) {
    const cents = Math.round(Number(base || 0) * 100)
    if (tier === 'revendedor') return Math.round((cents * 65) / 100) / 100
    return cents / 100
  }

  let r = null
  try {
    r = $app.findRecordById('products', id)
  } catch (err) {
    throw new NotFoundError('Produto não encontrado.')
  }
  if (!r.getBool('active')) throw new NotFoundError('Produto indisponível.')

  const base = r.getFloat('price')
  const stock = r.getFloat('stock')
  return e.json(200, {
    tier: tier,
    id: r.id,
    name: r.getString('name'),
    sku: r.getString('sku'),
    category: r.getString('category'),
    segment: r.getString('segment'),
    price: priceOf(base),
    price_varejo: Math.round(base * 100) / 100,
    discount_pct: tier === 'revendedor' ? 35 : 0,
    image_url: r.getString('image_url') || null,
    sizes: r.getStringSlice('sizes'),
    stock: stock,
    available: stock > 0,
    description: r.getString('notes'),
  })
})
