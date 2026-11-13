// POST /backend/v1/manutencao/limpar-teste?t=<TINY_SYNC_SECRET>
// Remove pedidos de teste criados durante a validação da API do app e devolve
// o estoque dos itens. Restrito ao segredo do backend; nunca exposto no app.
routerAdd('POST', '/backend/v1/manutencao/limpar-teste', (e) => {
  const expected = $secrets.get('TINY_SYNC_SECRET') || ''
  const given = String((e.requestInfo().query || {}).t || '')
  if (!expected || given !== expected) throw new ForbiddenError('Acesso negado.')

  const removed = []
  const orders = $app.findRecordsByFilter('orders', 'channel = "app"', '-created', 50, 0)
  for (let i = 0; i < orders.length; i++) {
    const o = orders[i]
    if (!o.getString('owner')) {
      // pedido sem dono = criado pela validação da API, não por um vendedor logado
      const items = $app.findRecordsByFilter('order_items', 'order = {:o}', '', 200, 0, { o: o.id })
      for (let k = 0; k < items.length; k++) {
        // o hook de delete devolve a quantidade ao estoque
        $app.delete(items[k])
      }
      removed.push(o.getString('code'))
      $app.delete(o)
    }
  }

  return e.json(200, { ok: true, removed: removed })
})
