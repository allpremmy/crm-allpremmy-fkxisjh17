// Mantém contacts.last_purchase_at e agenda a régua de recompra
// quando um item de pedido é lançado.
// O intervalo de recompra vem do produto: perfumaria usa o ciclo do perfume
// (padrão 120 dias para árabe/europeu), vestuário usa 90. O contato pode ter
// um intervalo próprio em notes? Não: usamos o maior ciclo entre os itens.
onRecordAfterCreateSuccess((e) => {
  try {
    const orderId = e.record.getString('order')
    if (!orderId) return e.next()

    let order = null
    try {
      order = $app.findRecordById('orders', orderId)
    } catch (_) {
      return e.next()
    }
    if (order.getString('status') === 'cancelado') return e.next()

    const contactId = order.getString('contact')
    if (!contactId) return e.next()

    const placed = order.getString('placed_at') || new DateTime().string()

    // ciclo de recompra: maior entre os itens do pedido
    let ciclo = 0
    try {
      const itens = $app.findRecordsByFilter('order_items', 'order = {:o}', '', 200, 0, {
        o: orderId,
      })
      for (let i = 0; i < itens.length; i++) {
        const pid = itens[i].getString('product')
        if (!pid) continue
        try {
          const p = $app.findRecordById('products', pid)
          const dias = p.getInt('reorder_days')
          if (dias > 0 && dias > ciclo) ciclo = dias
        } catch (_) {}
      }
    } catch (_) {}

    if (ciclo === 0) {
      // sem ciclo cadastrado no produto: usa o padrão por segmento
      const p0 = e.record.getString('product')
      let seg = 'vestuario'
      if (p0) {
        try {
          seg = $app.findRecordById('products', p0).getString('segment') || 'vestuario'
        } catch (_) {}
      }
      ciclo = seg === 'perfumaria' ? 120 : 90
    }

    const contact = $app.findRecordById('contacts', contactId)
    const atual = contact.getString('last_purchase_at')
    if (!atual || placed > atual) {
      contact.set('last_purchase_at', placed)
    }
    const proximo = new DateTime(
      new Date(new Date(placed.replace(' ', 'T')).getTime() + ciclo * 86400000).toISOString(),
    ).string()
    contact.set('recompra_next_at', proximo)
    contact.set('recompra_step', 0)
    contact.set('recompra_paused', false)
    $app.save(contact)
  } catch (err) {
    $app
      .logger()
      .warn('recompra agendar falhou', 'err', String(err && err.message ? err.message : err))
  }
  e.next()
}, 'order_items')
