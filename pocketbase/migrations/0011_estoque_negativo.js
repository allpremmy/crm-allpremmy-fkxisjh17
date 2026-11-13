// Estoque pode ser negativo: o Tiny devolve saldo negativo quando há venda sem entrada.
// Sem isso, ~700 produtos eram recusados na sincronização.
migrate(
  (app) => {
    const products = app.findCollectionByNameOrId('products')
    ;['stock', 'stock_min', 'tiny_available'].forEach((name) => {
      const field = products.fields.getByName(name)
      if (field) field.min = null
    })
    app.save(products)
  },
  (app) => {
    const products = app.findCollectionByNameOrId('products')
    ;['stock', 'stock_min', 'tiny_available'].forEach((name) => {
      const field = products.fields.getByName(name)
      if (field) field.min = 0
    })
    app.save(products)
  },
)
