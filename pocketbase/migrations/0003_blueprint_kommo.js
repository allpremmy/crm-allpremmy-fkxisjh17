// Blueprint Kommo aplicado: 7 etapas, score de qualificação, SLA e segmento perfumaria
migrate(
  (app) => {
    // --- deals: etapa "Qualificado" no funil ---
    const deals = app.findCollectionByNameOrId('deals')
    const stage = deals.fields.getByName('stage')
    if (stage) {
      stage.values = [
        'novo',
        'contato',
        'qualificado',
        'proposta',
        'negociacao',
        'ganho',
        'perdido',
      ]
    }
    if (!deals.fields.getByName('segment')) {
      deals.fields.add(
        new SelectField({
          name: 'segment',
          values: ['vestuario', 'perfumaria', 'ambos'],
          maxSelect: 1,
        }),
      )
    }
    if (!deals.fields.getByName('score')) {
      deals.fields.add(new NumberField({ name: 'score', min: 0, max: 100, onlyInt: true }))
    }
    if (!deals.fields.getByName('score_fit')) {
      deals.fields.add(new NumberField({ name: 'score_fit', min: 0, max: 50, onlyInt: true }))
    }
    if (!deals.fields.getByName('score_intent')) {
      deals.fields.add(new NumberField({ name: 'score_intent', min: 0, max: 50, onlyInt: true }))
    }
    if (!deals.fields.getByName('first_contact_at')) {
      deals.fields.add(new DateField({ name: 'first_contact_at' }))
    }
    if (!deals.fields.getByName('next_action_at')) {
      deals.fields.add(new DateField({ name: 'next_action_at' }))
    }
    if (!deals.fields.getByName('touch_count')) {
      deals.fields.add(new NumberField({ name: 'touch_count', min: 0, onlyInt: true }))
    }
    app.save(deals)

    // --- contacts: segmento de interesse ---
    const contacts = app.findCollectionByNameOrId('contacts')
    if (!contacts.fields.getByName('segment')) {
      contacts.fields.add(
        new SelectField({
          name: 'segment',
          values: ['vestuario', 'perfumaria', 'ambos'],
          maxSelect: 1,
        }),
      )
    }
    if (!contacts.fields.getByName('last_purchase_at')) {
      contacts.fields.add(new DateField({ name: 'last_purchase_at' }))
    }
    app.save(contacts)

    // --- products: perfumaria e segmento ---
    const products = app.findCollectionByNameOrId('products')
    const category = products.fields.getByName('category')
    if (category) {
      category.values = [
        'camisa',
        'camiseta',
        'calca',
        'bermuda',
        'terno',
        'jaqueta',
        'acessorio',
        'perfume',
        'outro',
      ]
    }
    if (!products.fields.getByName('segment')) {
      products.fields.add(
        new SelectField({
          name: 'segment',
          values: ['vestuario', 'perfumaria'],
          maxSelect: 1,
        }),
      )
    }
    if (!products.fields.getByName('reorder_days')) {
      products.fields.add(new NumberField({ name: 'reorder_days', min: 0, onlyInt: true }))
    }
    app.save(products)
  },
  (app) => {
    const deals = app.findCollectionByNameOrId('deals')
    ;[
      'segment',
      'score',
      'score_fit',
      'score_intent',
      'first_contact_at',
      'next_action_at',
      'touch_count',
    ].forEach((n) => {
      try {
        deals.fields.removeByName(n)
      } catch (_) {}
    })
    const stage = deals.fields.getByName('stage')
    if (stage) stage.values = ['novo', 'contato', 'proposta', 'negociacao', 'ganho', 'perdido']
    app.save(deals)

    const contacts = app.findCollectionByNameOrId('contacts')
    ;['segment', 'last_purchase_at'].forEach((n) => {
      try {
        contacts.fields.removeByName(n)
      } catch (_) {}
    })
    app.save(contacts)

    const products = app.findCollectionByNameOrId('products')
    ;['segment', 'reorder_days'].forEach((n) => {
      try {
        products.fields.removeByName(n)
      } catch (_) {}
    })
    app.save(products)
  },
)
