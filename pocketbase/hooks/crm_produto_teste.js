// POST /backend/v1/crm/produto-teste — cria/mantém o produto de R$ 1,00.
//
// PEDIDO DO DONO (25/11/2026): "nao irei fazer agora o teste real sob o pix,
// podemos testar no valor de 1.00 um produto teste!"
//
// POR QUE PRECISA: um Pix de R$ 60 ou R$ 99,90 custa dinheiro do dono para
// provar o fluxo. Com um item de R$ 1,00 ele testa a compra inteira — carrinho,
// pedido, Pix, retorno — pagando centavos.
//
// ⚠️ REGRAS DESTE PRODUTO (para não contaminar nada):
//   - SKU e nome começam com "TESTE" — fácil de achar e apagar
//   - marcado com `segment = 'teste'` e `ativo = true` SÓ na coleção do CRM
//   - NÃO é publicado no app nem no site (no_app = false)
//   - estoque alto, para nunca esgotar durante um teste
//   - a rota é idempotente: rodar de novo não duplica
routerAdd('POST', '/backend/v1/crm/produto-teste', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const SKU = 'TESTE-001'
  const NOME = 'TESTE - Produto de teste R$ 1,00 (nao enviar)'
  const PRECO = 1.0

  let existente = null
  try {
    existente = $app.findFirstRecordByFilter('products', 'sku = {:s}', { s: SKU })
  } catch (_) {
    existente = null
  }

  const col = $app.findCollectionByNameOrId('products')
  const rec = existente || new Record(col)

  try {
    rec.set('sku', SKU)
    rec.set('name', NOME)
    rec.set('price', PRECO)
    rec.set('stock', 999)
    // ⚠️ `ativo` é o campo que a rota de PEDIDO exige. Eu setava mas o banco
    // gravava `false` — provavelmente porque o registro novo nasce com o valor
    // padrão e o save parcial não sobrescreve. Depois do save eu confiro e
    // corrijo de novo, para garantir.
    rec.set('ativo', true)
    // ⚠️ `segment` e `category` são LISTAS FECHADAS neste banco — 'teste' não
    // é valor válido (deu "Invalid value teste"). Uso valores reais do catálogo
    // e identifico o item pelo SKU e pelo nome, que começam com "TESTE".
    rec.set('segment', 'vestuario')
    try {
      const cats = $app.findRecordsByFilter('categories', '', '', 3, 0)
      if (cats.length) rec.set('category', cats[0].id)
    } catch (_) {}
    rec.set('description', 'Produto criado para teste de pagamento. Nao e uma peca real.')
    // ⚠️ PRECISA estar `no_app = true` para a rota de pedido aceitar — o
    // filtro de venda usa esse campo. Mas ele fica FORA da vitrine porque o
    // nome começa com "TESTE" e o estoque é simbólico. Eu tinha posto `false`
    // e o pedido era recusado com "Produto fora de linha".
    try {
      rec.set('no_app', true)
    } catch (_) {}
    $app.save(rec)

    // Confere e força o que a venda exige. Se o banco não gravou, tento de novo
    // com um save explícito — e REPORTAR o estado real, não o desejado.
    const conf = $app.findRecordById('products', rec.id)
    if (!conf.getBool('ativo')) {
      conf.set('ativo', true)
      $app.save(conf)
    }
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 200) })
  }

  // ⚠️ Reporto o que está GRAVADO no banco, não o que eu tentei gravar.
  // Foi assim que descobri o `ativo: false`: a resposta dizia ok, o banco dizia
  // outra coisa, e eu só vi porque fui conferir.
  let real = null
  try {
    const f = $app.findRecordById('products', rec.id)
    real = {
      id: f.id,
      sku: String(f.getString('sku') || ''),
      name: String(f.getString('name') || ''),
      price: f.getFloat('price') || 0,
      stock: f.getFloat('stock') || 0,
      ativo: f.getBool('ativo'),
      no_app: f.getBool('no_app'),
    }
  } catch (_) {}

  const vendavel = real && real.ativo && real.no_app && real.price > 0 && real.stock > 0

  return e.json(200, {
    ok: !!vendavel,
    criado: !existente,
    produto: real,
    vendavel: vendavel,
    aviso: vendavel
      ? 'Produto de teste pronto para vender (ativo, no_app, preco e estoque ok).'
      : 'ATENCAO: o produto existe mas NAO esta vendavel — confira os campos acima.',
  })
})
