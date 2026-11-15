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

  // ---- FILTROS (14/11/2026) ----
  // tamanho: aceita UM ("M") ou vários separados por vírgula ("M,G")
  const tamanhos = String(q.get('tamanho') || '')
    .split(',')
    .map(function (s) {
      return s.trim().toUpperCase()
    })
    .filter(function (s) {
      return s
    })
  // cor: comparação por conter, sem acento e sem caixa ("azul" acha "AZUL MARINHO")
  const corFiltro = String(q.get('cor') || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  // preço: faixa em reais, sempre sobre o preço do TIER de quem consulta
  const precoMin = parseFloat(q.get('preco_min') || '') || 0
  const precoMax = parseFloat(q.get('preco_max') || '') || 0
  // novidade: só o que foi publicado nos últimos N dias
  const novidadeDias = parseInt(q.get('novidade') || '0', 10) || 0
  // disponibilidade: "1" esconde o esgotado (é o que quase todo cliente quer)
  const soDisponivel = String(q.get('disponivel') || '') === '1'
  // ordenação: nome (padrão) | menor | maior | novo
  const ordenar = String(q.get('ordenar') || '')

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
  // normaliza texto para comparar cor e busca sem acento/caixa
  const semAcento = function (s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
  }

  // O filtro de tamanho precisa olhar DUAS fontes: o campo `sizes` (que agora
  // é preenchido na importação do Tiny) e o próprio NOME do produto, porque a
  // imensa maioria dos SKUs tem o tamanho só no fim do nome
  // ("Calça sarja com elastano - AZUL MARINHO - 46"). Sem o nome, filtrar por
  // "46" devolveria quase nada.
  const tamanhoCombina = function (r) {
    if (!tamanhos.length) return true
    const doCampo = r.getStringSlice('sizes')
    for (let i = 0; i < doCampo.length; i++) {
      if (tamanhos.indexOf(String(doCampo[i]).toUpperCase()) >= 0) return true
    }
    const partes = String(r.getString('name') || '').split(' - ')
    const ultimo = String(partes[partes.length - 1] || '')
      .trim()
      .toUpperCase()
    return tamanhos.indexOf(ultimo) >= 0
  }

  const novidadeCorte = novidadeDias > 0 ? Date.now() - novidadeDias * 86400000 : 0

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
      if (search && semAcento(nome).indexOf(semAcento(search)) < 0) continue

      // filtros novos
      if (!tamanhoCombina(r)) continue
      if (corFiltro) {
        const corCampo = semAcento(r.getString('colors'))
        const corNome = semAcento(nome)
        if (corCampo.indexOf(corFiltro) < 0 && corNome.indexOf(corFiltro) < 0) continue
      }
      if (soDisponivel && !(r.getFloat('stock') > 0)) continue
      if (precoMin > 0 || precoMax > 0) {
        const precoTier = priceOf(r.getFloat('price'), r.getFloat('cost'))
        if (precoMin > 0 && precoTier < precoMin) continue
        if (precoMax > 0 && precoTier > precoMax) continue
      }
      if (novidadeCorte > 0) {
        const pub = r.getDateTime('publicado_em')
        const quando = pub && !pub.isZero() ? pub.unix() * 1000 : 0
        if (quando < novidadeCorte) continue
      }
      records.push(r)
    }
  } catch (err) {
    throw new InternalServerError('Não foi possível ler o catálogo agora.')
  }

  // ---- ordenação ----
  // Padrão: quem tem estoque primeiro, depois alfabético. As opções pedidas
  // mudam a ordem mas NUNCA jogam esgotado na frente de disponível — isso
  // irrita o cliente mais do que ajuda.
  if (ordenar === 'menor' || ordenar === 'maior') {
    records.sort(function (a, b) {
      const pa = priceOf(a.getFloat('price'), a.getFloat('cost'))
      const pb = priceOf(b.getFloat('price'), b.getFloat('cost'))
      return ordenar === 'menor' ? pa - pb : pb - pa
    })
  } else if (ordenar === 'novo') {
    records.sort(function (a, b) {
      const pa = a.getDateTime('publicado_em')
      const pb = b.getDateTime('publicado_em')
      const va = pa && !pa.isZero() ? pa.unix() : 0
      const vb = pb && !pb.isZero() ? pb.unix() : 0
      return vb - va
    })
  } else {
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
  }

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

  // ---- valores disponíveis para montar os filtros na tela ----
  // Só faz sentido oferecer o que existe de verdade: filtro de tamanho "46"
  // num catálogo sem 46 é beco sem saída. Calculado sobre o que sobrou dos
  // outros filtros, para o número ir encolhendo conforme a pessoa refina.
  const tamanhosDisponiveis = []
  const coresDisponiveis = []
  for (let i = 0; i < records.length; i++) {
    const doCampo = records[i].getStringSlice('sizes')
    for (let k = 0; k < doCampo.length; k++) {
      const t = String(doCampo[k]).toUpperCase()
      if (t && tamanhosDisponiveis.indexOf(t) < 0) tamanhosDisponiveis.push(t)
    }
    const partes = String(records[i].getString('name') || '').split(' - ')
    if (partes.length >= 2) {
      const ultimo = String(partes[partes.length - 1] || '')
        .trim()
        .toUpperCase()
      const NUMS = []
      for (let n = 36; n <= 56; n++) NUMS.push(String(n))
      const LETRAS = ['PP', 'P', 'M', 'G', 'GG', 'XGG', 'G1', 'G2', 'G3', 'UNICO']
      if (
        (NUMS.indexOf(ultimo) >= 0 || LETRAS.indexOf(ultimo) >= 0) &&
        tamanhosDisponiveis.indexOf(ultimo) < 0
      ) {
        tamanhosDisponiveis.push(ultimo)
      }
    }
    const cor = String(records[i].getString('colors') || '').trim()
    if (cor && coresDisponiveis.indexOf(cor) < 0 && coresDisponiveis.length < 40) {
      coresDisponiveis.push(cor)
    }
  }
  // ordena tamanho: letras na ordem do corpo, depois numérico crescente
  const ORDEM_LETRA = ['PP', 'P', 'M', 'G', 'GG', 'XGG', 'G1', 'G2', 'G3', 'UNICO']
  tamanhosDisponiveis.sort(function (a, b) {
    const ia = ORDEM_LETRA.indexOf(a)
    const ib = ORDEM_LETRA.indexOf(b)
    if (ia >= 0 && ib >= 0) return ia - ib
    if (ia >= 0) return -1
    if (ib >= 0) return 1
    return parseInt(a, 10) - parseInt(b, 10)
  })
  coresDisponiveis.sort()

  return e.json(200, {
    tier: tier,
    user: userId || null,
    page: page,
    perPage: perPage,
    total_items: records.length,
    filtros: {
      tamanhos: tamanhosDisponiveis,
      cores: coresDisponiveis,
      preco_min: 30,
      preco_max: 250,
    },
    itens: items,
    items: items,
  })
})
