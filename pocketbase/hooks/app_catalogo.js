// GET /backend/v1/app/produtos — catálogo do app.
// O preço é SEMPRE calculado aqui: revendedor aprovado paga 65% do preço de
// varejo (35% de desconto). O app nunca calcula nem envia preço.
routerAdd('GET', '/backend/v1/app/produtos', (e) => {
  // ---- perfil: token opcional (visitante cai em varejo) ----
  let tier = 'varejo'
  let userId = ''
  const auth = e.request.header.get('Authorization') || ''
  if (auth.indexOf('Bearer ') === 0) {
    try {
      const u = $app.findAuthRecordByToken(auth.slice(7))
      if (u) {
        userId = u.id
        if (u.getString('tier') === 'revendedor' && u.getBool('tier_approved')) tier = 'revendedor'
      }
    } catch (_) {
      tier = 'varejo'
    }
  }

  // ---- preço: centavos primeiro, para não tropeçar em float ----
  // PISO DE MARGEM (14/11/2026): o desconto de 35% do revendedor deixava
  // 180 produtos sendo vendidos abaixo do custo (camiseta era 25,8% do mix).
  // Regra: o preço do revendedor NUNCA fica abaixo de custo * 1,25, ou seja,
  // garante no mínimo 20% de margem bruta. Produto sem custo cadastrado segue
  // com os 35% normais, porque não há como calcular o piso.
  const MARGEM_MIN = 0.2
  const priceCentsOf = function (base, cost) {
    const cents = Math.round(Number(base || 0) * 100)
    if (tier !== 'revendedor') return cents
    const comDesconto = Math.round((cents * 65) / 100)
    const costCents = Math.round(Number(cost || 0) * 100)
    if (costCents <= 0) return comDesconto
    const piso = Math.ceil(costCents / (1 - MARGEM_MIN))
    return comDesconto < piso ? piso : comDesconto
  }
  const priceOf = function (base, cost) {
    return priceCentsOf(base, cost) / 100
  }
  const descontoDe = function (base, cost) {
    if (tier !== 'revendedor') return 0
    const cents = Math.round(Number(base || 0) * 100)
    if (cents <= 0) return 0
    return Math.round((1 - priceCentsOf(base, cost) / cents) * 100)
  }

  const clean = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/["\\]/g, '')
  }

  const q = e.request.url.query()
  const category = clean(q.get('categoria'))
  const search = clean(q.get('q'))
  let page = parseInt(q.get('page'), 10) || 1
  if (page < 1) page = 1
  let perPage = parseInt(q.get('perPage'), 10) || 24
  if (perPage < 1) perPage = 24
  if (perPage > 60) perPage = 60

  // TRAVA DE PUBLICACAO (autorizada pelo dono em 14/11/2026):
  // so aparece no app o produto que o administrador publicou (no_app = true).
  // O catalogo inteiro do Tiny continua no CRM, mas nao vai para a loja sem
  // aprovacao. Filtramos em memoria porque neste backend filtro com literal
  // de string falha ("could not convert ... to dbx.Expression").
  let records = []
  try {
    const todos = $app.findRecordsByFilter('products', '', '-stock,name', 5000, 0)
    for (let i = 0; i < todos.length; i++) {
      const r = todos[i]
      if (!r.getBool('active')) continue
      if (!r.getBool('no_app')) continue // <-- a trava
      const cat = r.getString('category')
      const nome = r.getString('name')
      if (category && cat !== category) continue
      if (search && nome.toLowerCase().indexOf(search.toLowerCase()) < 0) continue
      records.push(r)
    }
  } catch (err) {
    throw new InternalServerError('Não foi possível ler o catálogo agora.')
  }

  // quem tem estoque aparece primeiro; empatados, ordem alfabética
  const comEstoque = []
  const semEstoque = []
  for (let i = 0; i < records.length; i++) {
    if (records[i].getFloat('stock') > 0) comEstoque.push(records[i])
    else semEstoque.push(records[i])
  }
  comEstoque.sort(function (a, b) {
    return a.getString('name').localeCompare(b.getString('name'))
  })
  semEstoque.sort(function (a, b) {
    return a.getString('name').localeCompare(b.getString('name'))
  })
  records = comEstoque.concat(semEstoque)

  const start = (page - 1) * perPage
  const slice = records.slice(start, start + perPage)
  const items = []
  for (let i = 0; i < slice.length; i++) {
    const r = slice[i]
    const base = r.getFloat('price')
    const cost = r.getFloat('cost')
    const stock = r.getFloat('stock')
    items.push({
      id: r.id,
      name: r.getString('name'),
      sku: r.getString('sku'),
      category: r.getString('category'),
      segment: r.getString('segment'),
      price: priceOf(base, cost),
      price_varejo: Math.round(base * 100) / 100,
      discount_pct: descontoDe(base, cost),
      image_url: r.getString('image_url') || null,
      sizes: r.getStringSlice('sizes'),
      stock: stock,
      available: stock > 0,
    })
  }

  return e.json(200, {
    tier: tier,
    user: userId || null,
    page: page,
    perPage: perPage,
    total_items: records.length,
    items: items,
  })
})
