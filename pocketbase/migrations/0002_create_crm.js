// CRM AllPremmy — estrutura base (contatos, funil, interações, catálogo, pedidos, pós-venda, metas)
migrate(
  (app) => {
    const AUTH = "@request.auth.id != ''"
    const AUTO = [
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ]

    // ---------- contatos ----------
    const contacts = new Collection({
      name: 'contacts',
      type: 'base',
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: AUTH,
      deleteRule: AUTH,
      fields: [
        { name: 'name', type: 'text', required: true, max: 120 },
        { name: 'phone', type: 'text', max: 30 },
        { name: 'email', type: 'email' },
        { name: 'doc', type: 'text', max: 30 },
        { name: 'company', type: 'text', max: 120 },
        {
          name: 'kind',
          type: 'select',
          values: ['pessoa_fisica', 'loja_revenda'],
          maxSelect: 1,
        },
        {
          name: 'source',
          type: 'select',
          values: ['loja', 'whatsapp', 'instagram', 'site', 'atacado', 'indicacao', 'outro'],
          maxSelect: 1,
        },
        { name: 'city', type: 'text', max: 80 },
        { name: 'state', type: 'text', max: 2 },
        { name: 'notes', type: 'text', max: 4000 },
        {
          name: 'owner',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
        },
        ...AUTO,
      ],
      indexes: [
        'CREATE INDEX idx_contacts_name ON contacts (name)',
        'CREATE INDEX idx_contacts_phone ON contacts (phone)',
        'CREATE INDEX idx_contacts_owner ON contacts (owner)',
      ],
    })
    app.save(contacts)

    // ---------- catálogo ----------
    const products = new Collection({
      name: 'products',
      type: 'base',
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: AUTH,
      deleteRule: AUTH,
      fields: [
        { name: 'name', type: 'text', required: true, max: 120 },
        { name: 'sku', type: 'text', max: 40 },
        {
          name: 'category',
          type: 'select',
          values: [
            'camisa',
            'camiseta',
            'calca',
            'bermuda',
            'terno',
            'jaqueta',
            'acessorio',
            'outro',
          ],
          maxSelect: 1,
        },
        { name: 'sizes', type: 'select', values: ['PP', 'P', 'M', 'G', 'GG', 'XGG'], maxSelect: 6 },
        { name: 'colors', type: 'text', max: 200 },
        { name: 'price', type: 'number', min: 0 },
        { name: 'cost', type: 'number', min: 0 },
        { name: 'active', type: 'bool' },
        { name: 'notes', type: 'text', max: 2000 },
        ...AUTO,
      ],
      indexes: ['CREATE INDEX idx_products_sku ON products (sku)'],
    })
    app.save(products)

    // ---------- funil / oportunidades ----------
    const deals = new Collection({
      name: 'deals',
      type: 'base',
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: AUTH,
      deleteRule: AUTH,
      fields: [
        { name: 'title', type: 'text', required: true, max: 140 },
        {
          name: 'contact',
          type: 'relation',
          required: true,
          collectionId: contacts.id,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'stage',
          type: 'select',
          values: ['novo', 'contato', 'proposta', 'negociacao', 'ganho', 'perdido'],
          maxSelect: 1,
        },
        { name: 'value', type: 'number', min: 0 },
        {
          name: 'channel',
          type: 'select',
          values: ['loja', 'whatsapp', 'instagram', 'site', 'atacado', 'indicacao', 'outro'],
          maxSelect: 1,
        },
        { name: 'expected_close', type: 'date' },
        { name: 'loss_reason', type: 'text', max: 2000 },
        { name: 'notes', type: 'text', max: 4000 },
        {
          name: 'owner',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
        },
        ...AUTO,
      ],
      indexes: [
        'CREATE INDEX idx_deals_stage ON deals (stage)',
        'CREATE INDEX idx_deals_contact ON deals (contact)',
        'CREATE INDEX idx_deals_owner ON deals (owner)',
      ],
    })
    app.save(deals)

    // ---------- interações / tarefas ----------
    const activities = new Collection({
      name: 'activities',
      type: 'base',
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: AUTH,
      deleteRule: AUTH,
      fields: [
        { name: 'title', type: 'text', required: true, max: 160 },
        {
          name: 'kind',
          type: 'select',
          values: ['ligacao', 'whatsapp', 'email', 'visita', 'reuniao', 'tarefa'],
          maxSelect: 1,
        },
        {
          name: 'contact',
          type: 'relation',
          collectionId: contacts.id,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'deal',
          type: 'relation',
          collectionId: deals.id,
          maxSelect: 1,
          cascadeDelete: true,
        },
        { name: 'due', type: 'date' },
        { name: 'done', type: 'bool' },
        { name: 'notes', type: 'text', max: 4000 },
        {
          name: 'owner',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
        },
        ...AUTO,
      ],
      indexes: [
        'CREATE INDEX idx_activities_due ON activities (due)',
        'CREATE INDEX idx_activities_deal ON activities (deal)',
      ],
    })
    app.save(activities)

    // ---------- pedidos ----------
    const orders = new Collection({
      name: 'orders',
      type: 'base',
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: AUTH,
      deleteRule: AUTH,
      fields: [
        { name: 'code', type: 'text', max: 40 },
        {
          name: 'contact',
          type: 'relation',
          required: true,
          collectionId: contacts.id,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'deal',
          type: 'relation',
          collectionId: deals.id,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'status',
          type: 'select',
          values: ['rascunho', 'confirmado', 'producao', 'enviado', 'entregue', 'cancelado'],
          maxSelect: 1,
        },
        {
          name: 'channel',
          type: 'select',
          values: ['loja', 'whatsapp', 'instagram', 'site', 'atacado', 'indicacao', 'outro'],
          maxSelect: 1,
        },
        { name: 'total', type: 'number', min: 0 },
        { name: 'discount', type: 'number', min: 0 },
        { name: 'placed_at', type: 'date' },
        { name: 'delivery_at', type: 'date' },
        { name: 'notes', type: 'text', max: 4000 },
        {
          name: 'owner',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
        },
        ...AUTO,
      ],
      indexes: [
        'CREATE INDEX idx_orders_contact ON orders (contact)',
        'CREATE INDEX idx_orders_status ON orders (status)',
        'CREATE INDEX idx_orders_placed ON orders (placed_at)',
      ],
    })
    app.save(orders)

    // ---------- itens do pedido ----------
    const orderItems = new Collection({
      name: 'order_items',
      type: 'base',
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: AUTH,
      deleteRule: AUTH,
      fields: [
        {
          name: 'order',
          type: 'relation',
          required: true,
          collectionId: orders.id,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'product',
          type: 'relation',
          collectionId: products.id,
          maxSelect: 1,
          cascadeDelete: false,
        },
        { name: 'description', type: 'text', max: 200 },
        {
          name: 'size',
          type: 'select',
          values: ['PP', 'P', 'M', 'G', 'GG', 'XGG', 'unico'],
          maxSelect: 1,
        },
        { name: 'color', type: 'text', max: 60 },
        { name: 'qty', type: 'number', required: true, min: 1, onlyInt: true },
        { name: 'unit_price', type: 'number', min: 0 },
        ...AUTO,
      ],
      indexes: ['CREATE INDEX idx_order_items_order ON order_items (order)'],
    })
    app.save(orderItems)

    // ---------- pós-venda / trocas ----------
    const afterSales = new Collection({
      name: 'after_sales',
      type: 'base',
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: AUTH,
      deleteRule: AUTH,
      fields: [
        {
          name: 'order',
          type: 'relation',
          required: true,
          collectionId: orders.id,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'contact',
          type: 'relation',
          collectionId: contacts.id,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'kind',
          type: 'select',
          values: ['troca', 'devolucao', 'defeito', 'ajuste'],
          maxSelect: 1,
        },
        {
          name: 'status',
          type: 'select',
          values: ['aberto', 'em_analise', 'resolvido', 'recusado'],
          maxSelect: 1,
        },
        { name: 'reason', type: 'text', max: 2000 },
        { name: 'resolution', type: 'text', max: 2000 },
        { name: 'opened_at', type: 'date' },
        { name: 'resolved_at', type: 'date' },
        {
          name: 'owner',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
        },
        ...AUTO,
      ],
      indexes: ['CREATE INDEX idx_after_sales_status ON after_sales (status)'],
    })
    app.save(afterSales)

    // ---------- metas ----------
    const goals = new Collection({
      name: 'goals',
      type: 'base',
      listRule: AUTH,
      viewRule: AUTH,
      createRule: AUTH,
      updateRule: AUTH,
      deleteRule: AUTH,
      fields: [
        { name: 'period', type: 'text', required: true, max: 7 },
        {
          name: 'owner',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
        },
        { name: 'target_amount', type: 'number', min: 0 },
        { name: 'commission_pct', type: 'number', min: 0, max: 100 },
        { name: 'notes', type: 'text', max: 2000 },
        ...AUTO,
      ],
      indexes: ['CREATE INDEX idx_goals_period ON goals (period)'],
    })
    app.save(goals)
  },
  (app) => {
    const names = [
      'goals',
      'after_sales',
      'order_items',
      'orders',
      'activities',
      'deals',
      'products',
      'contacts',
    ]
    for (let i = 0; i < names.length; i++) {
      try {
        app.delete(app.findCollectionByNameOrId(names[i]))
      } catch (_) {}
    }
  },
)
