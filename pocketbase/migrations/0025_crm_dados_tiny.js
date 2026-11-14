// 0025 — prepara o CRM para receber o historico real do Tiny.
//
// PROBLEMA: contacts, orders, order_items, deals estao VAZIOS. Sem historico
// nao existe RFM, cashback, campanha, painel nem relatorio — tudo depende de
// venda real. O Tiny TEM o dado: 154 contatos e 336 pedidos (medido 14/11).
//
// Esta migracao so ACRESCENTA campos (nada e apagado nem reescrito):
//   contacts: tiny_id, rfm_*, ultima_compra, total_gasto, qtd_compras, ticket_medio
//   orders:   tiny_id, numero_tiny, valor_produtos, valor_desconto, valor_frete,
//             situacao_tiny, loja, vendedor_nome, origem
//   order_items: custo congelado ja existe (custo_unitario_venda)
//
// O import roda depois, por rota, e preenche.
migrate(
  (app) => {
    // ---------------- contacts ----------------
    const contacts = app.findCollectionByNameOrId('contacts')
    const camposC = [
      { name: 'tiny_id', type: 'text', max: 30 },
      { name: 'tiny_codigo', type: 'text', max: 30 },
      { name: 'tipo_pessoa', type: 'text', max: 20 },
      { name: 'celular', type: 'text', max: 30 },
      // RFM + agregados (calculados a partir dos pedidos)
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
      // comportamento
      { name: 'categorias_compradas', type: 'text', max: 500 },
      { name: 'comprou_perfume', type: 'bool' },
      { name: 'nunca_voltou', type: 'bool' },
      { name: 'potencial_revendedor', type: 'bool' },
    ]
    for (let i = 0; i < camposC.length; i++) {
      if (!contacts.fields.getByName(camposC[i].name)) {
        const f = camposC[i]
        if (f.type === 'date') contacts.fields.add(new DateField({ name: f.name }))
        else if (f.type === 'bool') contacts.fields.add(new BoolField({ name: f.name }))
        else if (f.type === 'number')
          contacts.fields.add(
            new NumberField({
              name: f.name,
              min: f.min === undefined ? null : f.min,
              max: f.max === undefined ? null : f.max,
              onlyInt: !!f.onlyInt,
            }),
          )
        else contacts.fields.add(new TextField({ name: f.name, max: f.max }))
      }
    }
    app.save(contacts)
    // INDICE NAO-UNICO: todos os contatos existentes tem tiny_id vazio (''),
    // e um indice UNIQUE em varios '' falha por constraint. A deduplicacao
    // fica na logica do import (procura pelo tiny_id antes de criar).
    contacts.indexes = (contacts.indexes || [])
      .filter(function (i) {
        return i.indexOf('idx_contacts_tiny') < 0
      })
      .concat([
        'CREATE INDEX idx_contacts_tiny ON contacts (tiny_id)',
        'CREATE INDEX idx_contacts_rfm ON contacts (rfm_segmento)',
        'CREATE INDEX idx_contacts_ultima ON contacts (ultima_compra)',
      ])
    app.save(contacts)

    // ---------------- orders ----------------
    const orders = app.findCollectionByNameOrId('orders')
    const camposO = [
      { name: 'tiny_id', type: 'text', max: 30 },
      { name: 'numero_tiny', type: 'text', max: 30 },
      { name: 'valor_produtos', type: 'number', min: 0 },
      { name: 'valor_frete', type: 'number', min: 0 },
      { name: 'situacao_tiny', type: 'number', min: 0, onlyInt: true },
      { name: 'loja', type: 'text', max: 60 },
      { name: 'vendedor_nome', type: 'text', max: 120 },
      { name: 'origem_pedido', type: 'text', max: 60 },
    ]
    for (let i = 0; i < camposO.length; i++) {
      if (!orders.fields.getByName(camposO[i].name)) {
        const f = camposO[i]
        if (f.type === 'number')
          orders.fields.add(
            new NumberField({
              name: f.name,
              min: f.min === undefined ? null : f.min,
              onlyInt: !!f.onlyInt,
            }),
          )
        else orders.fields.add(new TextField({ name: f.name, max: f.max }))
      }
    }
    app.save(orders)
    orders.indexes = (orders.indexes || [])
      .filter(function (i) {
        return i.indexOf('idx_orders_tiny') < 0 && i.indexOf('idx_orders_placed2') < 0
      })
      .concat([
        'CREATE INDEX idx_orders_tiny ON orders (tiny_id)',
        'CREATE INDEX idx_orders_placed2 ON orders (placed_at)',
      ])
    app.save(orders)

    // ---------------- order_items ----------------
    const items = app.findCollectionByNameOrId('order_items')
    if (!items.fields.getByName('tiny_produto_id')) {
      items.fields.add(new TextField({ name: 'tiny_produto_id', max: 30 }))
    }
    app.save(items)

    // ---------------- goals (meta por loja/canal) ----------------
    const goals = app.findCollectionByNameOrId('goals')
    ;[
      { name: 'loja', type: 'text', max: 60 },
      {
        name: 'canal',
        type: 'select',
        values: ['loja', 'whatsapp', 'instagram', 'site', 'atacado', 'indicacao', 'outro'],
      },
    ].forEach((f) => {
      if (!goals.fields.getByName(f.name)) {
        if (f.type === 'select')
          goals.fields.add(new SelectField({ name: f.name, maxSelect: 1, values: f.values }))
        else goals.fields.add(new TextField({ name: f.name, max: f.max }))
      }
    })
    app.save(goals)
  },
  (app) => {
    // sem volta: campos aditivos usados pelo import
  },
)
