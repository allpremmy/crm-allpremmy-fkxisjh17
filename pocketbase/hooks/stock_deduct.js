// Baixa de estoque: ao lançar um item no pedido, desconta a quantidade do catálogo.
// Ao excluir o item, devolve. Sem produto vinculado, não mexe em nada.
onRecordAfterCreateSuccess((e) => {
  try {
    const productId = e.record.getString('product')
    if (productId) {
      const qty = e.record.getInt('qty') || 0
      const product = $app.findRecordById('products', productId)
      const current = product.getFloat('stock')
      const base = typeof current === 'number' ? current : 0
      const next = base - qty
      product.set('stock', next < 0 ? 0 : next)
      $app.save(product)
    }
  } catch (err) {
    $app.logger().warn('stock deduct failed', 'err', String(err && err.message ? err.message : err))
  }
  e.next()
}, 'order_items')

onRecordAfterDeleteSuccess((e) => {
  try {
    const productId = e.record.getString('product')
    if (productId) {
      const qty = e.record.getInt('qty') || 0
      const product = $app.findRecordById('products', productId)
      const current = product.getFloat('stock')
      const base = typeof current === 'number' ? current : 0
      product.set('stock', base + qty)
      $app.save(product)
    }
  } catch (err) {
    $app
      .logger()
      .warn('stock restore failed', 'err', String(err && err.message ? err.message : err))
  }
  e.next()
}, 'order_items')
