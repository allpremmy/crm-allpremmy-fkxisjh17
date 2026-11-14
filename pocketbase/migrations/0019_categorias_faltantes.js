// 0019 — categorias que faltavam no catálogo.
// 163 peças (4,8%) estavam em "outro" por falta de categoria: 34 regatas,
// 25 suéteres, 32 mochilas, 17 bolsas/pochete/shoulder, 42 golas + infantis.
// Elas somem de qualquer relatório de mix enquanto ficam em "outro".
migrate(
  (app) => {
    const products = app.findCollectionByNameOrId('products')
    const cat = products.fields.getByName('category')
    const novas = ['regata', 'sueter', 'mochila', 'bolsa', 'infantil']
    let mudou = false
    novas.forEach((v) => {
      if (cat.values.indexOf(v) < 0) {
        cat.values = cat.values.concat([v])
        mudou = true
      }
    })
    if (mudou) app.save(products)

    // classificação por nome — conservadora, só o que o nome diz sem dúvida
    const regras = [
      { re: 'regata', cat: 'regata' },
      { re: 'sueter', cat: 'sueter' },
      { re: 'mochila', cat: 'mochila' },
      { re: 'bolsa', cat: 'bolsa' },
      { re: 'infantil', cat: 'infantil' },
    ]

    const testa = function (nome, tipo) {
      const n = String(nome).toLowerCase()
      if (tipo === 'regata') return n.indexOf('regata') === 0 || n.indexOf(' regata') >= 0
      if (tipo === 'sueter')
        return (
          n.indexOf('suéter') >= 0 ||
          n.indexOf('sueter') >= 0 ||
          n.indexOf('moletom') >= 0 ||
          n.indexOf('blusa') >= 0
        )
      if (tipo === 'mochila') return n.indexOf('mochila') >= 0
      if (tipo === 'bolsa')
        return (
          n.indexOf('pochete') >= 0 ||
          n.indexOf('shoulder') >= 0 ||
          n.indexOf('shouder') >= 0 ||
          n.indexOf('bolsa') >= 0 ||
          n.indexOf('pochet') >= 0
        )
      if (tipo === 'infantil')
        return n.indexOf('infantil') >= 0 || n.indexOf('juvenil') >= 0 || n.indexOf('crian') >= 0
      return false
    }

    let n = 0
    const lista = app.findRecordsByFilter('products', 'category = "outro"', 'name', 1000, 0)
    for (let i = 0; i < lista.length; i++) {
      const r = lista[i]
      const nome = r.getString('name')
      for (let j = 0; j < regras.length; j++) {
        if (testa(nome, regras[j].cat)) {
          r.set('category', regras[j].cat)
          app.save(r)
          n++
          break
        }
      }
    }
    app.logger().info('categorias recategorizadas', 'total', String(n))
  },
  (app) => {
    const marcas = ['regata', 'sueter', 'mochila', 'bolsa', 'infantil']
    marcas.forEach(function (m) {
      const recs = app.findRecordsByFilter('products', 'category = {:c}', '', 5000, 0, { c: m })
      for (let i = 0; i < recs.length; i++) {
        recs[i].set('category', 'outro')
        app.save(recs[i])
      }
    })
    const products = app.findCollectionByNameOrId('products')
    const cat = products.fields.getByName('category')
    cat.values = cat.values.filter(function (v) {
      return marcas.indexOf(v) < 0
    })
    app.save(products)
  },
)
