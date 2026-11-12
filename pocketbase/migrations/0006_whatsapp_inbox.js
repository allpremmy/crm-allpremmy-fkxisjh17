// WhatsApp Cloud API — histórico de conversas e estado por contato
migrate(
  (app) => {
    // ---------- wa_messages ----------
    const messages = new Collection({
      name: 'wa_messages',
      type: 'base',
      listRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || owner = @request.auth.id)',
      viewRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || owner = @request.auth.id)',
      createRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || owner = @request.auth.id)',
      updateRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || owner = @request.auth.id)',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      fields: [
        {
          name: 'contact',
          type: 'relation',
          required: true,
          collectionId: 'pbc_1930317162',
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'deal', type: 'relation', collectionId: 'pbc_612317808', maxSelect: 1 },
        { name: 'phone', type: 'text', max: 30 },
        {
          name: 'direction',
          type: 'select',
          maxSelect: 1,
          values: ['recebida', 'enviada'],
          required: true,
        },
        { name: 'body', type: 'text', max: 4000 },
        {
          name: 'kind',
          type: 'select',
          maxSelect: 1,
          values: ['texto', 'imagem', 'audio', 'video', 'documento', 'local', 'contato', 'outro'],
        },
        { name: 'wa_message_id', type: 'text', max: 150 },
        {
          name: 'status',
          type: 'select',
          maxSelect: 1,
          values: ['recebida', 'enviada', 'entregue', 'lida', 'erro'],
        },
        { name: 'media_id', type: 'text', max: 200 },
        { name: 'error', type: 'text', max: 300 },
        { name: 'owner', type: 'relation', collectionId: '_pb_users_auth_', maxSelect: 1 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_wa_messages_wamid ON wa_messages (wa_message_id)',
        'CREATE INDEX idx_wa_messages_contact ON wa_messages (contact)',
        'CREATE INDEX idx_wa_messages_created ON wa_messages (created)',
        'CREATE INDEX idx_wa_messages_owner ON wa_messages (owner)',
      ],
    })
    app.save(messages)

    // ---------- contacts: estado da conversa ----------
    const contacts = app.findCollectionByNameOrId('contacts')
    if (!contacts.fields.getByName('wa_last_in_at')) {
      contacts.fields.add(new DateField({ name: 'wa_last_in_at' }))
    }
    if (!contacts.fields.getByName('wa_last_text')) {
      contacts.fields.add(new TextField({ name: 'wa_last_text', max: 400 }))
    }
    if (!contacts.fields.getByName('wa_unread')) {
      contacts.fields.add(new NumberField({ name: 'wa_unread', min: 0, onlyInt: true }))
    }
    app.save(contacts)

    // ---------- deals: origem da conversa ----------
    const deals = app.findCollectionByNameOrId('deals')
    if (!deals.fields.getByName('wa_phone')) {
      deals.fields.add(new TextField({ name: 'wa_phone', max: 30 }))
    }
    app.save(deals)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('wa_messages'))
    } catch (_) {}

    const contacts = app.findCollectionByNameOrId('contacts')
    ;['wa_last_in_at', 'wa_last_text', 'wa_unread'].forEach((n) => {
      try {
        contacts.fields.removeByName(n)
      } catch (_) {}
    })
    app.save(contacts)

    const deals = app.findCollectionByNameOrId('deals')
    try {
      deals.fields.removeByName('wa_phone')
    } catch (_) {}
    app.save(deals)
  },
)
