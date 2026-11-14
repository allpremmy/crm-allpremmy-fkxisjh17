// 0021 — fecha de vez: "Porta cartão" tem acento e não casou com "porta cartao".
// E "sapato" é acessório. Só isso sobrou em "outro".
migrate(
  (app) => {
    let n = 0
    const lista = app.findRecordsByFilter('products', 'category = "outro"', 'name', 1000, 0)
    for (let i = 0; i < lista.length; i++) {
      const r = lista[i]
      const nome = String(r.getString('name')).toLowerCase()
      if (nome.indexOf('porta cart') >= 0 || nome.indexOf('sapato') >= 0) {
        r.set('category', 'acessorio')
        app.save(r)
        n++
      }
    }
    app.logger().info('outro para acessorio', 'total', String(n))
  },
  (app) => {},
)
