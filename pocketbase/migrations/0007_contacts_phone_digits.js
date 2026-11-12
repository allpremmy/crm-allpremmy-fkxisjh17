// Telefone normalizado (só dígitos) para deduplicação confiável —
// a Meta manda o wa_id em dígitos, mas o CRM guarda o telefone formatado.
migrate(
  (app) => {
    const contacts = app.findCollectionByNameOrId('contacts')
    if (!contacts.fields.getByName('phone_digits')) {
      contacts.fields.add(new TextField({ name: 'phone_digits', max: 20 }))
    }
    contacts.indexes = (contacts.indexes || []).concat([
      'CREATE INDEX idx_contacts_phone_digits ON contacts (phone_digits)',
    ])
    app.save(contacts)

    // preenche as linhas que já existem
    const rows = app.findRecordsByFilter('contacts', '', '', 0, 0)
    for (let i = 0; i < rows.length; i++) {
      const rec = rows[i]
      const digits = String(rec.getString('phone') || '').replace(/\D/g, '')
      if (digits && !rec.getString('phone_digits')) {
        rec.set('phone_digits', digits)
        app.save(rec)
      }
    }
  },
  (app) => {
    const contacts = app.findCollectionByNameOrId('contacts')
    try {
      contacts.fields.removeByName('phone_digits')
    } catch (_) {}
    contacts.indexes = (contacts.indexes || []).filter(
      (i) => i.indexOf('idx_contacts_phone_digits') < 0,
    )
    app.save(contacts)
  },
)
