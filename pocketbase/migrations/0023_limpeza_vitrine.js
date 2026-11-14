// 0023 — limpeza de itens que NAO devem aparecer no app.
//
// Achado em 14/11/2026 ao auditar os 72 produtos publicados:
//   - "perfume amostra" (R$ 50, estoque 0) nao e produto de venda, e amostra
//     interna. Nao pode ficar na vitrine.
//   - Todo produto com estoque ZERO tambem nao deve aparecer: o cliente
//     entra, se interessa e descobre que acabou. Isso queima a primeira
//     impressao de um app recem-lancado.
//
// Esta migracao despublica os dois casos. Nao apaga nada: o produto continua
// no CRM e pode ser publicado depois com um clique.
migrate(
  (app) => {
    let despublicados = 0
    let amostras = 0
    let semEstoque = 0

    let todos = []
    try {
      todos = app.findRecordsByFilter('products', '', '-stock', 5000, 0)
    } catch (_) {
      todos = []
    }

    for (let i = 0; i < todos.length; i++) {
      const r = todos[i]
      if (!r.getBool('no_app')) continue

      const nome = String(r.getString('name') || '').toLowerCase()
      const estoque = r.getFloat('stock') || 0

      const ehAmostra =
        nome.indexOf('amostra') >= 0 ||
        nome.indexOf('teste') >= 0 ||
        nome.indexOf('mostruario') >= 0 ||
        nome.indexOf('mostruário') >= 0

      if (ehAmostra) {
        r.set('no_app', false)
        app.save(r)
        despublicados++
        amostras++
        continue
      }

      if (estoque <= 0) {
        r.set('no_app', false)
        app.save(r)
        despublicados++
        semEstoque++
      }
    }

    try {
      app
        .logger()
        .info(
          'limpeza da vitrine',
          'despublicados',
          String(despublicados),
          'amostras',
          String(amostras),
          'sem_estoque',
          String(semEstoque),
        )
    } catch (_) {}
  },
  (app) => {
    // sem volta: correcao de curadoria
  },
)
