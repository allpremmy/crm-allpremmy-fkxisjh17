// 0022 — limpeza dos pedidos de teste da rodada do app de 13/11/2026 (login,
// grade e "combinar no WhatsApp"). Os pedidos são reais no banco e baixaram
// estoque de verdade, então esta migração remove tudo e devolve a quantidade.
//
// Idempotente: rodar de novo não encontra nada e não faz nada.
migrate(
  (app) => {
    const NOMES = ['Teste App', 'Loja Alpha', 'Revenda Teste', 'Teste grade']
    const CODES = ['PED-261113-FWCK', 'PED-261113-DM5N', 'PED-261113-XQUR']

    let pedidos = []
    try {
      pedidos = app.findRecordsByFilter('orders', 'code ~ "PED-261113"', '-created', 100, 0)
    } catch (_) {
      pedidos = []
    }

    let removidos = 0
    for (let i = 0; i < pedidos.length; i++) {
      const order = pedidos[i]
      const code = order.getString('code')

      let contato = null
      try {
        contato = app.findRecordById('contacts', order.getString('contact'))
      } catch (_) {
        contato = null
      }
      const nome = contato ? contato.getString('name') : ''

      // só toca no que é teste: pelo nome do contato ou pelo código do pedido
      if (NOMES.indexOf(nome) < 0 && CODES.indexOf(code) < 0) continue

      // itens primeiro: o hook onRecordAfterDeleteSuccess devolve o estoque.
      // Como reforço, o estoque também é conferido aqui (se o hook não rodar,
      // o saldo seria perdido para sempre).
      let itens = []
      try {
        itens = app.findRecordsByFilter('order_items', 'order = {:o}', '', 200, 0, {
          o: order.id,
        })
      } catch (_) {
        itens = []
      }
      for (let j = 0; j < itens.length; j++) {
        const it = itens[j]
        const pid = it.getString('product')
        const qty = it.getInt('qty') || 0
        let antes = null
        if (pid) {
          try {
            antes = app.findRecordById('products', pid).getFloat('stock')
          } catch (_) {
            antes = null
          }
        }
        try {
          app.delete(it)
        } catch (_) {}
        // o hook já devolveu; se não devolveu (mesmo valor), devolve aqui
        if (pid && antes !== null) {
          try {
            const prod = app.findRecordById('products', pid)
            if (prod.getFloat('stock') === antes) {
              prod.set('stock', antes + qty)
              app.save(prod)
            }
          } catch (_) {}
        }
      }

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
    }

    // usuário de testador do app usado nesta rodada
    try {
      const u = app.findAuthRecordByEmail('users', 'allyson.teste.app@allpremmy.com.br')
      if (u) app.delete(u)
    } catch (_) {}

    try {
      app.logger().info('0022 limpeza pedidos teste app', 'removidos', String(removidos))
    } catch (_) {}
  },
  (app) => {
    // sem volta: são dados de teste
  },
)
