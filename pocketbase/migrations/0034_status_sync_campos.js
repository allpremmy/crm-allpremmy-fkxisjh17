// 0034 — campos e índice para o sync automatico de status.
//
// PROBLEMA QUE ISSO RESOLVE: o Tiny tinha 291 entregues e o CRM 289. Dois
// pedidos mudaram de status e o CRM ficou defasado. Consequencia em dinheiro:
// o NPS espera status 'entregue' — pedido preso em 'enviado' NUNCA entra na
// regua de pesquisa.
//
// O sync de status ja existe (POST /tiny/sync-status) mas roda manual. Aqui
// criamos o campo que permite saber QUANDO cada pedido teve o status conferido
// e quando ele esta atrasado na fila.
migrate(
  (app) => {
    try {
      const orders = app.findCollectionByNameOrId('orders')
      if (!orders.fields.getByName('status_synced_at')) {
        orders.fields.add(new DateField({ name: 'status_synced_at' }))
      }
      if (!orders.fields.getByName('status_anterior')) {
        orders.fields.add(new TextField({ name: 'status_anterior', max: 30 }))
      }
      app.save(orders)

      const idx = orders.indexes || []
      if (idx.join('|').indexOf('idx_orders_status_sync') < 0) {
        orders.indexes = idx.concat([
          'CREATE INDEX idx_orders_status_sync ON orders (status_synced_at)',
        ])
        app.save(orders)
      }
    } catch (err) {
      app.logger().warn('0034 orders status sync', 'err', String(err).slice(0, 200))
    }
  },
  (app) => {
    try {
      const orders = app.findCollectionByNameOrId('orders')
      ;['status_synced_at', 'status_anterior'].forEach(function (n) {
        try {
          orders.fields.removeByName(n)
        } catch (_) {}
      })
      app.save(orders)
    } catch (_) {}
  },
)
