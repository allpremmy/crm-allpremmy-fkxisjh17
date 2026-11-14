// 0017 — automação de recompra e reativação.
// - contacts.last_purchase_at passa a ser mantido sozinho pelo pedido.
// - campos de controle da régua (qual toque já saiu e quando é o próximo).
// - deals ganham closed_at consistente (já existe, só garantimos o índice).
migrate(
  (app) => {
    const contacts = app.findCollectionByNameOrId('contacts')
    if (!contacts.fields.getByName('recompra_step')) {
      contacts.fields.add(new NumberField({ name: 'recompra_step', min: 0, onlyInt: true }))
    }
    if (!contacts.fields.getByName('recompra_next_at')) {
      contacts.fields.add(new DateField({ name: 'recompra_next_at' }))
    }
    if (!contacts.fields.getByName('recompra_paused')) {
      contacts.fields.add(new BoolField({ name: 'recompra_paused' }))
    }
    app.save(contacts)

    contacts.indexes = (contacts.indexes || []).concat([
      'CREATE INDEX idx_contacts_recompra ON contacts (recompra_next_at)',
      'CREATE INDEX idx_contacts_last_purchase ON contacts (last_purchase_at)',
    ])
    app.save(contacts)

    const acts = app.findCollectionByNameOrId('activities')
    const kind = acts.fields.getByName('kind')
    if (kind && kind.values.indexOf('recompra') < 0) {
      kind.values = kind.values.concat(['recompra', 'reativacao'])
      app.save(acts)
    }
  },
  (app) => {
    const contacts = app.findCollectionByNameOrId('contacts')
    ;['recompra_step', 'recompra_next_at', 'recompra_paused'].forEach((n) => {
      try {
        contacts.fields.removeByName(n)
      } catch (_) {}
    })
    contacts.indexes = (contacts.indexes || []).filter(
      (i) => i.indexOf('idx_contacts_recompra') < 0 && i.indexOf('idx_contacts_last_purchase') < 0,
    )
    app.save(contacts)

    const acts = app.findCollectionByNameOrId('activities')
    const kind = acts.fields.getByName('kind')
    if (kind) {
      kind.values = kind.values.filter((v) => v !== 'recompra' && v !== 'reativacao')
      app.save(acts)
    }
  },
)
