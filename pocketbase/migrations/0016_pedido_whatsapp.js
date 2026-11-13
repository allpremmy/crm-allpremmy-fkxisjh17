// 0016 — forma de pagamento e finalizacao pelo WhatsApp no pedido.
// Antes o metodo de pagamento ficava apenas dentro de `notes` (texto livre),
// o que impossibilita relatorio. Aqui vira campo consultavel.
// `canal_fechamento` separa quem fechou no app de quem foi concluir no
// atendimento humano pelo WhatsApp — e e isso que mede o quanto o app
// entrega de conversa pronta para a loja.
migrate(
  (app) => {
    const orders = app.findCollectionByNameOrId('orders')

    if (!orders.fields.getByName('forma_pagamento')) {
      orders.fields.add(
        new SelectField({
          name: 'forma_pagamento',
          values: ['pix', 'credito', 'boleto', 'whatsapp'],
          maxSelect: 1,
        }),
      )
    }
    if (!orders.fields.getByName('canal_fechamento')) {
      orders.fields.add(
        new SelectField({
          name: 'canal_fechamento',
          values: ['app', 'whatsapp'],
          maxSelect: 1,
        }),
      )
    }
    if (!orders.fields.getByName('whatsapp_enviado_at')) {
      orders.fields.add(new DateField({ name: 'whatsapp_enviado_at' }))
    }
    app.save(orders)

    orders.indexes = (orders.indexes || []).concat([
      'CREATE INDEX idx_orders_forma_pagamento ON orders (forma_pagamento)',
      'CREATE INDEX idx_orders_canal_fechamento ON orders (canal_fechamento)',
    ])
    app.save(orders)
  },
  (app) => {
    const orders = app.findCollectionByNameOrId('orders')
    ;['forma_pagamento', 'canal_fechamento', 'whatsapp_enviado_at'].forEach((n) => {
      try {
        orders.fields.removeByName(n)
      } catch (_) {}
    })
    orders.indexes = (orders.indexes || []).filter(
      (i) =>
        i.indexOf('idx_orders_forma_pagamento') < 0 && i.indexOf('idx_orders_canal_fechamento') < 0,
    )
    app.save(orders)
  },
)
