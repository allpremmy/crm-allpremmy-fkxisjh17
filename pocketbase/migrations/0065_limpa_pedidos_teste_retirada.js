// Remove os pedidos de TESTE criados ao validar a retirada na loja (15/11/2026).
// A rota /backend/v1/manutencao/limpar-teste está devolvendo 400, então a limpeza
// vai por migração, com código explícito — nada de varrer e apagar pedido real.
// O hook de delete dos itens já devolve a quantidade ao estoque.
migrate(
  (app) => {
    const CODES = ['PED-261115-939B', 'PED-261115-ALF6', 'PED-261115-XXXX']
    for (let i = 0; i < CODES.length; i++) {
      let o = null
      try {
        o = app.findFirstRecordByFilter('orders', 'code = {:c}', { c: CODES[i] })
      } catch (_) {
        continue
      }
      if (!o) continue
      const itens = app.findRecordsByFilter('order_items', 'order = {:o}', '', 200, 0, { o: o.id })
      for (let k = 0; k < itens.length; k++) app.delete(itens[k])
      app.delete(o)
    }
  },
  (app) => {
    // sem volta: são pedidos de teste
  },
)
