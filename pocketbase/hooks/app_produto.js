// GET /backend/v1/app/produtos/{id} — ficha do produto com o preço do tier.
routerAdd('GET', '/backend/v1/app/produtos/{id}', (e) => {
  const id = e.request.pathValue('id') || ''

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

  let r = null
  try {
    r = $app.findRecordById('products', id)
  } catch (err) {
    throw new NotFoundError('Produto não encontrado.')
  }
  if (!r.getBool('active')) throw new NotFoundError('Produto indisponível.')

  const baseCents = Math.round(r.getFloat('price') * 100)
  const unitCents = tier === 'revendedor' ? Math.round((baseCents * 65) / 100) : baseCents
  const stock = r.getFloat('stock')

  return e.json(200, {
    tier: tier,
    id: r.id,
    name: r.getString('name'),
    sku: r.getString('sku'),
    category: r.getString('category'),
    segment: r.getString('segment'),
    price: unitCents / 100,
    price_varejo: baseCents / 100,
    discount_pct: tier === 'revendedor' ? 35 : 0,
    image_url: r.getString('image_url') || null,
    sizes: r.getStringSlice('sizes'),
    stock: stock,
    available: stock > 0,
    description: r.getString('notes'),
  })
})
