// 0025 — prepara o CRM para receber o historico real do Tiny.
//
// PROBLEMA: contacts, orders, order_items, deals estao VAZIOS. Sem historico
// nao existe RFM, cashback, campanha, painel nem relatorio — tudo depende de
// venda real. O Tiny TEM o dado: 154 contatos e 336 pedidos (medido 14/11).
//
// Esta migracao so ACRESCENTA campos e indices. E DEFENSIVA: cada passo tem
// try/catch proprio, porque uma aplicacao parcial anterior pode ter deixado
// campos ou indices ja criados, e a migracao precisa poder rodar de novo.
migrate(
  (app) => {
    // ---------------- contacts ----------------
    try {
      const contacts = app.findCollectionByNameOrId('contacts')
      const addCampo = function (col, f) {
        if (col.fields.getByName(f.name)) return
        if (f.type === 'date') col.fields.add(new DateField({ name: f.name }))
        else if (f.type === 'bool') col.fields.add(new BoolField({ name: f.name }))
        else if (f.type === 'number')
          col.fields.add(
            new NumberField({
              name: f.name,
              min: f.min === undefined ? null : f.min,
              max: f.max === undefined ? null : f.max,
              onlyInt: !!f.onlyInt,
            }),
          )
        else col.fields.add(new TextField({ name: f.name, max: f.max }))
      }

      ;[
        { name: 'tiny_id', type: 'text', max: 30 },
        { name: 'tiny_codigo', type: 'text', max: 30 },
        { name: 'tipo_pessoa', type: 'text', max: 20 },
        { name: 'celular', type: 'text', max: 30 },
        { name: 'ultima_compra', type: 'date' },
        { name: 'primeira_compra', type: 'date' },
        { name: 'total_gasto', type: 'number', min: 0 },
        { name: 'qtd_compras', type: 'number', min: 0, onlyInt: true },
        { name: 'ticket_medio', type: 'number', min: 0 },
        { name: 'dias_sem_comprar', type: 'number', min: 0, onlyInt: true },
        { name: 'rfm_r', type: 'number', min: 1, max: 5, onlyInt: true },
        { name: 'rfm_f', type: 'number', min: 1, max: 5, onlyInt: true },
        { name: 'rfm_m', type: 'number', min: 1, max: 5, onlyInt: true },
        { name: 'rfm_score', type: 'text', max: 10 },
        { name: 'rfm_segmento', type: 'text', max: 40 },
        { name: 'rfm_atualizado_em', type: 'date' },
        { name: 'categorias_compradas', type: 'text', max: 500 },
        { name: 'comprou_perfume', type: 'bool' },
        { name: 'nunca_voltou', type: 'bool' },
        { name: 'potencial_revendedor', type: 'bool' },
      ].forEach(function (f) {
        addCampo(contacts, f)
      })
      app.save(contacts)
    } catch (err) {
      app.logger().warn('0025 contacts campos', 'err', String(err).slice(0, 200))
    }

    // indices (nao-unico: varios contatos tem tiny_id vazio)
    try {
      const contacts = app.findCollectionByNameOrId('contacts')
      const idx = contacts.indexes || []
      const novos = []
      if (idx.join('|').indexOf('idx_contacts_tiny') < 0)
        novos.push('CREATE INDEX idx_contacts_tiny ON contacts (tiny_id)')
      if (idx.join('|').indexOf('idx_contacts_rfm') < 0)
        novos.push('CREATE INDEX idx_contacts_rfm ON contacts (rfm_segmento)')
      if (idx.join('|').indexOf('idx_contacts_ultima') < 0)
        novos.push('CREATE INDEX idx_contacts_ultima ON contacts (ultima_compra)')
      if (novos.length) {
        contacts.indexes = idx.concat(novos)
        app.save(contacts)
      }
    } catch (err) {
      app.logger().warn('0025 contacts indices', 'err', String(err).slice(0, 200))
    }

    // ---------------- orders ----------------
    try {
      const orders = app.findCollectionByNameOrId('orders')
      const addCampoO = function (col, f) {
        if (col.fields.getByName(f.name)) return
        if (f.type === 'number')
          col.fields.add(
            new NumberField({
              name: f.name,
              min: f.min === undefined ? null : f.min,
              onlyInt: !!f.onlyInt,
            }),
          )
        else col.fields.add(new TextField({ name: f.name, max: f.max }))
      }
      ;[
        { name: 'tiny_id', type: 'text', max: 30 },
        { name: 'numero_tiny', type: 'text', max: 30 },
        { name: 'valor_produtos', type: 'number', min: 0 },
        { name: 'valor_frete', type: 'number', min: 0 },
        { name: 'situacao_tiny', type: 'number', min: 0, onlyInt: true },
        { name: 'loja', type: 'text', max: 60 },
        { name: 'vendedor_nome', type: 'text', max: 120 },
        { name: 'origem_pedido', type: 'text', max: 60 },
      ].forEach(function (f) {
        addCampoO(orders, f)
      })
      app.save(orders)
    } catch (err) {
      app.logger().warn('0025 orders campos', 'err', String(err).slice(0, 200))
    }

    try {
      const orders = app.findCollectionByNameOrId('orders')
      const idx = orders.indexes || []
      const novos = []
      if (idx.join('|').indexOf('idx_orders_tiny') < 0)
        novos.push('CREATE INDEX idx_orders_tiny ON orders (tiny_id)')
      if (idx.join('|').indexOf('idx_orders_placed2') < 0)
        novos.push('CREATE INDEX idx_orders_placed2 ON orders (placed_at)')
      if (novos.length) {
        orders.indexes = idx.concat(novos)
        app.save(orders)
      }
    } catch (err) {
      app.logger().warn('0025 orders indices', 'err', String(err).slice(0, 200))
    }

    // ---------------- order_items ----------------
    try {
      const items = app.findCollectionByNameOrId('order_items')
      if (!items.fields.getByName('tiny_produto_id')) {
        items.fields.add(new TextField({ name: 'tiny_produto_id', max: 30 }))
      }
      app.save(items)
    } catch (err) {
      app.logger().warn('0025 order_items', 'err', String(err).slice(0, 200))
    }

    // ---------------- goals (meta por loja/canal) ----------------
    try {
      const goals = app.findCollectionByNameOrId('goals')
      if (!goals.fields.getByName('loja'))
        goals.fields.add(new TextField({ name: 'loja', max: 60 }))
      if (!goals.fields.getByName('canal'))
        goals.fields.add(
          new SelectField({
            name: 'canal',
            maxSelect: 1,
            values: ['loja', 'whatsapp', 'instagram', 'site', 'atacado', 'indicacao', 'outro'],
          }),
        )
      app.save(goals)
    } catch (err) {
      app.logger().warn('0025 goals', 'err', String(err).slice(0, 200))
    }
  },
  (app) => {
    // sem volta: campos aditivos usados pelo import
  },
)
