// 0017 — corrige a grade de tamanhos nos pedidos e no catalogo.
//
// BUG REAL encontrado em teste: `order_items.size` era um select que so aceitava
// PP, P, M, G, GG, XGG e 'unico'. Toda venda de calca/bermuda em numeracao
// (38 a 52) era REJEITADA com "Invalid value 42" — ou seja, o app nao conseguia
// fechar pedido de bermuda nem de calca, que sao 1.057 dos 3.417 SKUs.
//
// A grade real da AllPremmy (memoria do projeto) e:
//   letras: PP, P, M, G, GG, G1, G2, G3   -> faltavam G1, G2 e G3
//   numeros: 36 a 56                      -> faltavam TODOS
//
// Correcao: ampliar as opcoes dos dois campos, preservando os dados existentes
// (nao troca o tipo do campo, so acrescenta valores — nada e perdido).
migrate(
  (app) => {
    const LETRAS = ['PP', 'P', 'M', 'G', 'GG', 'G1', 'G2', 'G3', 'XGG', 'unico']
    const NUMEROS = []
    for (let n = 36; n <= 56; n++) NUMEROS.push(String(n))
    const TODOS = LETRAS.concat(NUMEROS)

    // ---- order_items.size ----
    const items = app.findCollectionByNameOrId('order_items')
    let f = items.fields.getByName('size')
    if (f) {
      f.values = TODOS
      f.maxSelect = 1
      app.save(items)
    }

    // ---- products.sizes (lista de tamanhos que o produto oferece) ----
    const products = app.findCollectionByNameOrId('products')
    let g = products.fields.getByName('sizes')
    if (g) {
      g.values = TODOS
      // um produto pode oferecer varios tamanhos; 23 numeros + 10 letras
      if (!g.maxSelect || g.maxSelect < TODOS.length) g.maxSelect = TODOS.length
      app.save(products)
    }
  },
  (app) => {
    const LETRAS = ['PP', 'P', 'M', 'G', 'GG', 'XGG', 'unico']
    const items = app.findCollectionByNameOrId('order_items')
    const f = items.fields.getByName('size')
    if (f) {
      f.values = LETRAS
      f.maxSelect = 1
      app.save(items)
    }
    const products = app.findCollectionByNameOrId('products')
    const g = products.fields.getByName('sizes')
    if (g) {
      g.values = ['PP', 'P', 'M', 'G', 'GG', 'XGG']
      g.maxSelect = 6
      app.save(products)
    }
  },
)
