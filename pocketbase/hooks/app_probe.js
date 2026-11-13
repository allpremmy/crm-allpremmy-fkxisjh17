// GET /backend/v1/app/probe — sonda: corpo real do hook de categorias, em outro caminho.
routerAdd('GET', '/backend/v1/app/probe', (e) => {
  const all = $app.findRecordsByFilter('products', 'active = true', '', 0, 0)
  const count = {}
  for (let i = 0; i < all.length; i++) {
    const c = all[i].getString('category')
    if (!c) continue
    count[c] = (count[c] || 0) + 1
  }
  const items = []
  for (const key in count) {
    items.push({ id: key, count: count[key] })
  }
  return e.json(200, { total: all.length, items: items })
})
