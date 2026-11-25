// GET /backend/v1/crm/produto-teste — diagnóstico COMPARATIVO.
//
// POR QUE ESTE ARQUIVO EXISTE (25/11/2026): criei um produto de teste de R$ 1,00
// para o dono testar o Pix sem gastar. A rota de criação dizia "ok" e o banco
// gravava `ativo: false` — mesmo forçando. A rota de pedido recusava com
// "Produto fora de linha".
//
// Em vez de continuar adivinhando, esta rota compara o produto de TESTE com um
// produto REAL que vende, campo por campo. A diferença entre os dois é a
// resposta.
routerAdd('GET', '/backend/v1/crm/produto-teste', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const resp = { ok: true }

  // ---- produto de TESTE ----
  let teste = null
  try {
    const p = $app.findFirstRecordByFilter('products', 'sku = {:s}', { s: 'TESTE-001' })
    teste = {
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
      tiny_id: String(p.getString('tiny_id') || ''),
      crm_product_id: String(p.getString('crm_product_id') || ''),
      erp_source: String(p.getString('erp_source') || ''),
      is_modelo: p.getBool('is_modelo'),
    }
  } catch (err) {
    resp.teste = { erro: String(err).slice(0, 100) }
  }
  resp.teste = teste

  // ---- produto REAL que vende (referência) ----
  let real = null
  try {
    const lista = $app.findRecordsByFilter('products', '', '-stock', 60, 0)
    for (let i = 0; i < lista.length; i++) {
      const p = lista[i]
      if (!p.getBool('ativo')) continue
      if (!p.getBool('no_app')) continue
      if ((p.getFloat('stock') || 0) <= 0) continue
      real = {
        id: p.id,
        sku: String(p.getString('sku') || ''),
        price: p.getFloat('price') || 0,
        stock: p.getFloat('stock') || 0,
        ativo: p.getBool('ativo'),
        no_app: p.getBool('no_app'),
        segment: String(p.getString('segment') || ''),
        category: String(p.getString('category') || ''),
        image_url: String(p.getString('image_url') || '').length > 0,
        tiny_id: String(p.getString('tiny_id') || ''),
        crm_product_id: String(p.getString('crm_product_id') || ''),
        erp_source: String(p.getString('erp_source') || ''),
        is_modelo: p.getBool('is_modelo'),
      }
      break
    }
  } catch (err) {
    resp.real = { erro: String(err).slice(0, 100) }
  }
  resp.real = real

  // ---- a diferença que explica a recusa ----
  if (teste && real) {
    const dif = []
    const campos = [
      'ativo',
      'no_app',
      'segment',
      'image_url',
      'tiny_id',
      'crm_product_id',
      'erp_source',
      'is_modelo',
    ]
    for (let i = 0; i < campos.length; i++) {
      const c = campos[i]
      if (String(teste[c]) !== String(real[c])) {
        dif.push({ campo: c, teste: teste[c], real: real[c] })
      }
    }
    resp.diferencas = dif
    resp.diagnostico =
      dif.length === 0
        ? 'Nenhuma diferenca nos campos de venda — o problema esta na rota de pedido, nao no produto.'
        : 'A recusa vem destes campos: ' + dif.map((d) => d.campo).join(', ')
  }

  return e.json(200, resp)
})
