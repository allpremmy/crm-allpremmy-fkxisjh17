// GET /backend/v1/app/categorias — abas do catálogo do app.
// products.category está vazio porque o sync do Tiny não traz categoria de
// produto; até isso ser resolvido, a aba é derivada do segmento + palavras do
// nome. Quando category estiver preenchida, ela manda.
routerAdd('GET', '/backend/v1/app/categorias', (e) => {
  const all = $app.findRecordsByFilter('products', 'active = true', '', 0, 0)
  const count = {}
  for (let i = 0; i < all.length; i++) {
    const r = all[i]
    let c = r.getString('category')
    if (!c) {
      const n = r.getString('name').toLowerCase()
      if (r.getString('segment') === 'perfumaria') c = 'perfume'
      else if (n.indexOf('camiseta') >= 0) c = 'camiseta'
      else if (n.indexOf('camisa') >= 0) c = 'camisa'
      else if (n.indexOf('bermuda') >= 0 || n.indexOf('short') >= 0) c = 'bermuda'
      else if (n.indexOf('calca') >= 0 || n.indexOf('calça') >= 0) c = 'calca'
      else if (n.indexOf('jaqueta') >= 0 || n.indexOf('blazer') >= 0) c = 'jaqueta'
      else if (n.indexOf('terno') >= 0) c = 'terno'
      else if (
        n.indexOf('cinto') >= 0 ||
        n.indexOf('bone') >= 0 ||
        n.indexOf('boné') >= 0 ||
        n.indexOf('carteira') >= 0 ||
        n.indexOf('meia') >= 0
      ) {
        c = 'acessorio'
      } else c = 'outro'
    }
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
  return e.json(200, { total: all.length, items: items })
})
