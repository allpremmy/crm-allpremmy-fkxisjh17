// Baixa de estoque: ao lançar um item no pedido, desconta a quantidade do catálogo.
// Ao excluir o item, devolve. Sem produto vinculado, não mexe em nada.
function adjust(productId, delta) {
  if (!productId) return
  try {
    const product = $app.findRecordById('products', productId)
    const current = product.getFloat('stock')
    const base = typeof current === 'number' ? current : 0
    const next = base + delta
    product.set('stock', next < 0 ? 0 : next)
    $app.save(product)
  } catch (err) {
    $app
      .logger()
      .warn(
        'stock adjust failed',
        'product',
        productId,
        'err',
        String(err && err.message ? err.message : err),
      )
  }
}

onRecordAfterCreateSuccess((e) => {
  adjust(e.record.getString('product'), -(e.record.getInt('qty') || 0))
  e.next()
}, 'order_items')

onRecordAfterDeleteSuccess((e) => {
  adjust(e.record.getString('product'), e.record.getInt('qty') || 0)
  e.next()
}, 'order_items')
