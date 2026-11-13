// 0018 — limpeza dos pedidos de teste feitos por mim em 13/11/2026.
//
// Eu criei 2 pedidos de teste na API para provar que a finalizacao pelo
// WhatsApp funcionava. Eles sao pedidos REAIS no banco e descontaram estoque
// de verdade (1 unidade de "Bermuda black forever caunt - 42" cada).
// Esta migracao remove esses pedidos e devolve o estoque.
//
// Idempotente: se ja nao existirem, nao faz nada.
migrate(
  (app) => {
    const NOMES = ['Teste Jarvis', 'Teste Pix']
    let pedidos = []
    try {
      pedidos = app.findRecordsByFilter('orders', 'code ~ "PED-261113"', '-created', 50, 0)
    } catch (_) {
      pedidos = []
    }

    let removidos = 0
    for (let i = 0; i < pedidos.length; i++) {
      const order = pedidos[i]
      try {
        // so mexe se o contato do pedido for um dos meus testes
        const contactId = order.getString('contact')
        let contato = null
        try {
          contato = app.findRecordById('contacts', contactId)
        } catch (_) {
          contato = null
        }
        const nome = contato ? contato.getString('name') : ''
        if (NOMES.indexOf(nome) < 0) continue

        // devolve o estoque dos itens antes de apagar
        let itens = []
        try {
          itens = app.findRecordsByFilter('order_items', 'order = {:o}', '', 100, 0, {
            o: order.id,
          })
        } catch (_) {
          itens = []
        }
        for (let j = 0; j < itens.length; j++) {
          const it = itens[j]
          const pid = it.getString('product')
          if (!pid) continue
          try {
            const prod = app.findRecordById('products', pid)
            const qty = it.getInt('qty') || 0
            prod.set('stock', (prod.getFloat('stock') || 0) + qty)
            app.save(prod)
          } catch (_) {}
          try {
            app.delete(it)
          } catch (_) {}
        }

        // apaga o pedido, a oportunidade e o contato de teste
        const dealId = order.getString('deal')
        try {
          app.delete(order)
        } catch (_) {}
        if (dealId) {
          try {
            app.delete(app.findRecordById('deals', dealId))
          } catch (_) {}
        }
        if (contato) {
          try {
            app.delete(contato)
          } catch (_) {}
        }
        removidos++
      } catch (_) {}
    }

    try {
      app.logger().info('limpeza de pedidos de teste', 'removidos', String(removidos))
    } catch (_) {}
  },
  (app) => {
    // sem volta: dados de teste
  },
)
