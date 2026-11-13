// GET /backend/v1/app/categorias — categorias que têm produto ativo.
// Lista fixa (select do catálogo) filtrada pela existência de produto ativo,
// para o app não mostrar aba vazia.
routerAdd('GET', '/backend/v1/app/categorias', (e) => {
  const all = $app.findRecordsByFilter('products', 'active = true', '', 0, 0)
  const count = {}
  for (let i = 0; i < all.length; i++) {
    const c = all[i].getString('category')
    if (!c) continue
    count[c] = (count[c] || 0) + 1
  }
  const labels = {
    camisa: 'Camisas',
    camiseta: 'Camisetas',
    calca: 'Calças',
    bermuda: 'Bermudas',
    terno: 'Ternos',
    jaqueta: 'Jaquetas',
    acessorio: 'Acessórios',
    perfume: 'Perfumaria',
    outro: 'Outros',
  }
  const items = []
  for (const key in count) {
    items.push({ id: key, label: labels[key] || key, count: count[key] })
  }
  items.sort(function (a, b) {
    return b.count - a.count
  })
  return e.json(200, { items: items })
})
