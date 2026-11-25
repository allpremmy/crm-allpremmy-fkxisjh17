// GET /backend/v1/crm/produto-teste — DIAGNÓSTICO do produto de teste.
//
// POR QUE EXISTE (25/11/2026): a rota POST dizia "criado: true" com id
// `bfg2uw004i637dr`, mas o produto não aparecia na busca e a rota de pedido
// respondia "Produto fora de linha". Ou o save não persistiu, ou foi apagado,
// ou o filtro de venda exige outro campo.
//
// Esta rota responde: o registro existe? quais campos ele tem? por que a rota
// de venda o rejeita? Sem isso eu ficaria adivinhando.
routerAdd('GET', '/backend/v1/crm/produto-teste', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const alvo = String(q.id || 'bfg2uw004i637dr')

  const resp = { ok: true, procurando: alvo }

  // 1) por id
  try {
    const p = $app.findRecordById('products', alvo)
    resp.por_id = {
      encontrado: true,
      id: p.id,
      sku: String(p.getString('sku') || ''),
      name: String(p.getString('name') || ''),
      price: p.getFloat('price') || 0,
      stock: p.getFloat('stock') || 0,
      ativo: p.getBool('ativo'),
      no_app: p.getBool('no_app'),
      segment: String(p.getString('segment') || ''),
      category: String(p.getString('category') || ''),
      image_url: String(p.getString('image_url') || ''),
    }
  } catch (err) {
    resp.por_id = { encontrado: false, erro: String(err).slice(0, 100) }
  }

  // 2) por SKU
  try {
    const p2 = $app.findFirstRecordByFilter('products', 'sku = {:s}', { s: 'TESTE-001' })
    resp.por_sku = {
      encontrado: true,
      id: p2.id,
      no_app: p2.getBool('no_app'),
      ativo: p2.getBool('ativo'),
    }
  } catch (err) {
    resp.por_sku = { encontrado: false, erro: String(err).slice(0, 100) }
  }

  // 3) quantos produtos têm no_app = true (o filtro de venda)
  try {
    const lista = $app.findRecordsByFilter('products', '', '', 6000, 0)
    let comNoApp = 0
    let total = 0
    let teste = null
    for (let i = 0; i < lista.length; i++) {
      const p = lista[i]
      total++
      if (p.getBool('no_app')) comNoApp++
      if (String(p.getString('sku') || '') === 'TESTE-001') {
        teste = {
          id: p.id,
          no_app: p.getBool('no_app'),
          ativo: p.getBool('ativo'),
          stock: p.getFloat('stock'),
          price: p.getFloat('price'),
        }
      }
    }
    resp.resumo = { total_produtos: total, com_no_app: comNoApp, produto_teste: teste }
  } catch (err) {
    resp.resumo = { erro: String(err).slice(0, 100) }
  }

  return e.json(200, resp)
})
