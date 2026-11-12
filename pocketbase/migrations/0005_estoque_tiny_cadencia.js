// Estoque + integração Tiny + origem (UTM) + cadência automática
migrate(
  (app) => {
    // ---------- products: estoque e vínculo com o Tiny ----------
    const products = app.findCollectionByNameOrId('products')
    if (!products.fields.getByName('stock')) {
      products.fields.add(new NumberField({ name: 'stock', min: 0 }))
    }
    if (!products.fields.getByName('stock_min')) {
      products.fields.add(new NumberField({ name: 'stock_min', min: 0 }))
    }
    if (!products.fields.getByName('tiny_id')) {
      products.fields.add(new TextField({ name: 'tiny_id', max: 30 }))
    }
    if (!products.fields.getByName('tiny_synced_at')) {
      products.fields.add(new DateField({ name: 'tiny_synced_at' }))
    }
    if (!products.fields.getByName('variation')) {
      products.fields.add(new TextField({ name: 'variation', max: 120 }))
    }
    app.save(products)

    // ---------- contacts: origem rastreada (UTM) ----------
    const contacts = app.findCollectionByNameOrId('contacts')
    ;[
      { name: 'utm_source', max: 80 },
      { name: 'utm_medium', max: 80 },
      { name: 'utm_campaign', max: 80 },
      { name: 'whatsapp_labels', max: 200 },
    ].forEach((f) => {
      if (!contacts.fields.getByName(f.name)) {
        contacts.fields.add(new TextField(f))
      }
    })
    app.save(contacts)

    // ---------- deals: cadência automática ----------
    const deals = app.findCollectionByNameOrId('deals')
    if (!deals.fields.getByName('cadence_step')) {
      deals.fields.add(new NumberField({ name: 'cadence_step', min: 0, onlyInt: true }))
    }
    if (!deals.fields.getByName('cadence_next_at')) {
      deals.fields.add(new DateField({ name: 'cadence_next_at' }))
    }
    if (!deals.fields.getByName('cadence_paused')) {
      deals.fields.add(new BoolField({ name: 'cadence_paused' }))
    }
    app.save(deals)

    // índices
    products.indexes = (products.indexes || []).concat([
      'CREATE INDEX idx_products_tiny ON products (tiny_id)',
      'CREATE INDEX idx_products_segment ON products (segment)',
    ])
    app.save(products)

    deals.indexes = (deals.indexes || []).concat([
      'CREATE INDEX idx_deals_cadence ON deals (cadence_next_at)',
    ])
    app.save(deals)
  },
  (app) => {
    const products = app.findCollectionByNameOrId('products')
    ;['stock', 'stock_min', 'tiny_id', 'tiny_synced_at', 'variation'].forEach((n) => {
      try {
        products.fields.removeByName(n)
      } catch (_) {}
    })
    products.indexes = (products.indexes || []).filter(
      (i) => i.indexOf('idx_products_tiny') < 0 && i.indexOf('idx_products_segment') < 0,
    )
    app.save(products)

    const contacts = app.findCollectionByNameOrId('contacts')
    ;['utm_source', 'utm_medium', 'utm_campaign', 'whatsapp_labels'].forEach((n) => {
      try {
        contacts.fields.removeByName(n)
      } catch (_) {}
    })
    app.save(contacts)

    const deals = app.findCollectionByNameOrId('deals')
    ;['cadence_step', 'cadence_next_at', 'cadence_paused'].forEach((n) => {
      try {
        deals.fields.removeByName(n)
      } catch (_) {}
    })
    deals.indexes = (deals.indexes || []).filter((i) => i.indexOf('idx_deals_cadence') < 0)
    app.save(deals)
  },
)
