// 0040 — campos de pagamento no pedido (Mercado Pago em produção, 14/11/2026).
migrate(
  (app) => {
    const pedidos = app.findCollectionByNameOrId('orders')
    if (!pedidos.fields.getByName('pagamento_metodo')) {
      pedidos.fields.add(new TextField({ name: 'pagamento_metodo', max: 20 }))
    }
    if (!pedidos.fields.getByName('pagamento_id')) {
      pedidos.fields.add(new TextField({ name: 'pagamento_id', max: 40 }))
    }
    if (!pedidos.fields.getByName('pagamento_status')) {
      pedidos.fields.add(new TextField({ name: 'pagamento_status', max: 40 }))
    }
    if (!pedidos.fields.getByName('pagamento_erro')) {
      pedidos.fields.add(new TextField({ name: 'pagamento_erro', max: 300 }))
    }
    if (!pedidos.fields.getByName('pago_em')) {
      pedidos.fields.add(new DateField({ name: 'pago_em' }))
    }
    app.save(pedidos)

    pedidos.indexes = pedidos.indexes.concat([
      'CREATE INDEX idx_orders_pagamento ON orders (pagamento_id)',
      'CREATE INDEX idx_orders_pag_status ON orders (pagamento_status)',
    ])
    app.save(pedidos)
  },
  (app) => {
    const pedidos = app.findCollectionByNameOrId('orders')
    ;['pagamento_metodo', 'pagamento_id', 'pagamento_status', 'pagamento_erro', 'pago_em'].forEach(
      function (n) {
        try {
          pedidos.fields.removeByName(n)
        } catch (_) {}
      },
    )
    app.save(pedidos)
  },
)
