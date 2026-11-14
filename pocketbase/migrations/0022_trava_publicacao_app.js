// 0022 — trava de publicação: só entra no app o que o administrador publicar.
//
// CONTEXTO: o dono quer controlar o que aparece no app em vez de mandar o
// catálogo inteiro do Tiny. A regra nova:
//   - produto novo que chega do Tiny entra como NAO publicado (no_app = false);
//   - o catalogo do app le APENAS publicados;
//   - publicar/despublicar e ato de administrador, um por um ou em lote;
//   - NADA entra no app sem essa acao.
//
// Os perfumes que o dono JA verificou sao publicados agora (excecao unica,
// autorizada por ele em 14/11/2026). O resto fica fora.
//
// Tambem registra quem publicou e quando, para trilha.
migrate(
  (app) => {
    const products = app.findCollectionByNameOrId('products')

    if (!products.fields.getByName('no_app')) {
      products.fields.add(new BoolField({ name: 'no_app' }))
    }
    if (!products.fields.getByName('publicado_em')) {
      products.fields.add(new DateField({ name: 'publicado_em' }))
    }
    if (!products.fields.getByName('publicado_por')) {
      products.fields.add(new TextField({ name: 'publicado_por', max: 120 }))
    }
    app.save(products)

    products.indexes = (products.indexes || []).concat([
      'CREATE INDEX idx_products_no_app ON products (no_app)',
    ])
    app.save(products)

    // ---- excecao autorizada: publicar os perfumes verificados ----
    // O sync do Tiny grava `segment` = 'perfumaria' para perfume e o resto
    // como 'vestuario'. Publicamos apenas o segmento de perfumaria.
    const agora = new DateTime().string()
    let publicados = 0
    let total = 0

    let todos = []
    try {
      todos = app.findRecordsByFilter('products', '', '-stock', 5000, 0)
    } catch (_) {
      todos = []
    }

    for (let i = 0; i < todos.length; i++) {
      const rec = todos[i]
      total++
      const seg = String(rec.getString('segment') || '').toLowerCase()
      const nome = String(rec.getString('name') || '').toLowerCase()
      const ehPerfume = seg === 'perfumaria' || nome.indexOf('perfume') >= 0

      if (ehPerfume) {
        rec.set('no_app', true)
        rec.set('publicado_em', agora)
        rec.set('publicado_por', 'JARVIS (autorizado pelo dono)')
        app.save(rec)
        publicados++
      } else {
        // todo o resto fica FORA do app ate o dono publicar
        rec.set('no_app', false)
        app.save(rec)
      }
    }

    try {
      app
        .logger()
        .info('trava de publicacao', 'total', String(total), 'publicados', String(publicados))
    } catch (_) {}
  },
  (app) => {
    const products = app.findCollectionByNameOrId('products')
    ;['no_app', 'publicado_em', 'publicado_por'].forEach((n) => {
      try {
        products.fields.removeByName(n)
      } catch (_) {}
    })
    products.indexes = (products.indexes || []).filter((i) => i.indexOf('idx_products_no_app') < 0)
    app.save(products)
  },
)
