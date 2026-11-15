// ============================================================
// FASE 3 — VITRINE, MONTE O LOOK e AVISO DE NOVIDADE
// ============================================================
// Três rotas que transformam a home do app de grade em vitrine editorial.
//
// ORDEM DE PREÇO: o preço é SEMPRE calculado aqui, com a mesma regra do
// catálogo (revendedor aprovado = 65% do varejo, piso de 20% de margem). Nunca
// vem do banco pronto nem do aparelho.
//
// ARMADILHA DESTE BACKEND (já custou horas antes): findRecordsByFilter com
// literal de string no filtro falha no JSVM. Por isso as coleções pequenas
// (vitrine, looks) são carregadas em memória e filtradas em JS.

// ARMADILHA CONFIRMADA (QA reprovou em 15/11/2026): função declarada no TOPO
// deste arquivo NÃO existe em runtime — o JSVM do PocketBase roda cada
// callback numa VM separada e o topo não é compartilhado. Resultado:
// "ReferenceError: precoDo is not defined". A regra de preço tem de ser
// escrita INLINE dentro de cada callback.
routerAdd('GET', '/backend/v1/app/vitrine', (e) => {
  // regra de preço (idêntica ao catálogo: revendedor 65%, piso de 20%)
  const precoDo = function (r, tier) {
    const cents = Math.round(Number(r.getFloat('price') || 0) * 100)
    const appCents = Math.round(Number(r.getFloat('preco_app') || 0) * 100)
    const base = appCents > 0 ? appCents : cents
    if (tier !== 'revendedor') return base / 100
    const comDesconto = Math.round((base * 65) / 100)
    const costCents = Math.round(Number(r.getFloat('cost') || 0) * 100)
    if (costCents <= 0) return comDesconto / 100
    const piso = Math.ceil(costCents / (1 - 0.2))
    return (comDesconto < piso ? piso : comDesconto) / 100
  }
  // tier: visitante cai em varejo
  let tier = 'varejo'
  const auth = e.request.header.get('Authorization') || ''
  if (auth.indexOf('Bearer ') === 0) {
    try {
      const u = $app.findAuthRecordByToken(auth.slice(7))
      if (u && u.getString('tier') === 'revendedor' && u.getBool('tier_approved')) {
        tier = 'revendedor'
      }
    } catch (_) {}
  }

  const soPreco = function (r) {
    const base = r.getFloat('price')
    const appPreco = r.getFloat('preco_app')
    const cheio = appPreco > 0 ? appPreco : base
    return {
      id: r.id,
      name: r.getString('name'),
      sku: r.getString('sku'),
      category: r.getString('category'),
      segment: r.getString('segment'),
      price: precoDo(r, tier),
      price_varejo: Math.round(cheio * 100) / 100,
      discount_pct:
        tier === 'revendedor' ? Math.round((1 - precoDo(r, tier) / (cheio || 1)) * 100) : 0,
      image_url: r.getString('image_url') || null,
      sizes: r.getStringSlice('sizes'),
      colors: r.getString('colors') || '',
      stock: r.getFloat('stock'),
      available: r.getFloat('stock') > 0,
      exclusivo_app: r.getBool('exclusivo_app'),
      selo_app: r.getString('selo_app') || '',
    }
  }

  // produtos vivos do app, uma varredura só (as coleções de vitrine e look
  // consultam por id depois)
  const todos = $app.findRecordsByFilter('products', '', '-stock', 4000, 0)
  const porId = {}
  const vivos = []
  for (let i = 0; i < todos.length; i++) {
    const r = todos[i]
    porId[r.id] = r
    if (r.getBool('active') && r.getBool('no_app')) vivos.push(r)
  }

  // fila de vitrine (poucos registros: cabe em memória)
  let blocos = []
  try {
    blocos = $app.findRecordsByFilter('app_vitrine', '', 'ordem', 40, 0)
  } catch (_) {
    blocos = []
  }

  const out = []
  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i]
    if (!b.getBool('ativo')) continue
    const tipo = b.getString('tipo')
    const bloco = {
      id: b.id,
      tipo: tipo,
      titulo: b.getString('titulo'),
      subtitulo: b.getString('subtitulo'),
      imagem: b.getString('imagem') || null,
      video_url: b.getString('video_url') || null,
      cor_fundo: b.getString('cor_fundo') || null,
      destino: {
        tipo: b.getString('destino_tipo') || 'nenhum',
        valor: b.getString('destino_valor') || '',
      },
    }

    // BANNER e VIDEO não têm produtos: são arte de campanha. Carregar 12
    // produtos aqui era trabalho jogado fora (a home recebia 12 ids que a tela
    // não desenha) e ainda escondia as prateleiras, porque a condição do
    // fallback era "vitrine vazia".
    if (tipo === 'banner' || tipo === 'video') {
      bloco.produtos = []
      // a proporção da arte vai junto: o app desenha cada banner no formato em
      // que ele foi feito. Sem isso, um banner largo seria cortado no retrato
      // do carrossel — e o corte pega justamente o texto da campanha.
      const prop = b.getFloat('proporcao')
      if (prop > 0) bloco.proporcao = prop
      out.push(bloco)
      continue
    }

    const escolhidos = b.getStringSlice('produtos')
    const limite = b.getInt('limite') || 12
    const lista = []
    if (escolhidos.length) {
      for (let k = 0; k < escolhidos.length && lista.length < limite; k++) {
        const r = porId[escolhidos[k]]
        if (r && r.getBool('active') && r.getBool('no_app')) lista.push(soPreco(r))
      }
    } else {
      const cat = b.getString('filtro_categoria')
      const dias = b.getInt('filtro_novidade_dias') || 0
      const corte = dias > 0 ? Date.now() - dias * 86400000 : 0
      const vistos = {}
      // prioriza quem tem estoque
      const ordenados = vivos.slice().sort(function (x, y) {
        return (y.getFloat('stock') || 0) - (x.getFloat('stock') || 0)
      })
      for (let k = 0; k < ordenados.length && lista.length < limite; k++) {
        const r = ordenados[k]
        if (cat && r.getString('category') !== cat) continue
        if (corte > 0) {
          const pub = r.getDateTime('publicado_em')
          const quando = pub && !pub.isZero() ? pub.unix() * 1000 : 0
          if (quando < corte) continue
        }
        if (vistos[r.id]) continue
        vistos[r.id] = true
        lista.push(soPreco(r))
      }
    }
    bloco.produtos = lista
    out.push(bloco)
  }

  // ---- fallback e COMPLEMENTO ----
  // O app não pode abrir só com banner: o cliente rola duas telas de campanha e
  // não vê produto nenhum. A regra passou a ser: se NENHUM bloco traz
  // prateleira de produto, as automáticas entram depois dos banners. Assim a
  // home sempre tem campanha no topo E produto para comprar.
  const temPrateleira = out.some(function (b) {
    return b.produtos && b.produtos.length > 0
  })
  if (!temPrateleira) {
    const montar = function (titulo, filtro, limite) {
      const lista = []
      const ordenados = vivos.slice().sort(function (x, y) {
        return (y.getFloat('stock') || 0) - (x.getFloat('stock') || 0)
      })
      for (let k = 0; k < ordenados.length && lista.length < limite; k++) {
        if (filtro && !filtro(ordenados[k])) continue
        lista.push(soPreco(ordenados[k]))
      }
      return lista
    }
    const novidades = montar(
      'Novidades',
      function (r) {
        return r.getBool('exclusivo_app')
      },
      10,
    )
    if (novidades.length) {
      out.push({
        tipo: 'prateleira',
        titulo: 'Seleção AllPremmy',
        produtos: novidades,
        destino: { tipo: 'nenhum', valor: '' },
      })
    }
    // A prateleira "Prontas para levar" abria com CUECA, porque a ordem era
    // "maior estoque primeiro" — e cueca é o que tem mais saldo no cadastro.
    // Vitrine que abre com cueca não vende camisa: o cliente precisa ver
    // primeiro as peças de maior valor. Ordem corrigida: preço decrescente e
    // fora as categorias de baixo valor (cueca), que ficam no catálogo.
    const CATEGORIA_DE_BAIXO_VALOR = { cueca: 1 }
    const destaque = vivos
      .filter(function (r) {
        return !CATEGORIA_DE_BAIXO_VALOR[r.getString('category')]
      })
      .filter(function (r) {
        return r.getFloat('stock') > 0
      })
      .sort(function (a, b) {
        return (b.getFloat('price') || 0) - (a.getFloat('price') || 0)
      })
    // EFEITO COLATERAL da ordenação por preço (visto na captura de 15/11): os
    // 10 primeiros eram a MESMA calça de alfaiataria em cores diferentes. A
    // prateleira deve mostrar VARIEDADE — um modelo de cada, nunca 10 cores da
    // mesma peça. Agrupa pelo SKU-base (CLAF0010-2 e CLAF0010-3 são o mesmo
    // modelo) e fica com a cor de maior estoque.
    const skuBase = function (sku) {
      const t = String(sku || '').trim()
      if (!t) return t
      const m = /^(.*?)-\d{1,3}$/.exec(t)
      return m ? m[1] : t
    }
    const jaTemModelo = {}
    const listaDestaque = []
    for (let k = 0; k < destaque.length && listaDestaque.length < 10; k++) {
      const r = destaque[k]
      const base = skuBase(r.getString('sku')) || r.getString('name')
      if (jaTemModelo[base]) continue
      jaTemModelo[base] = true
      listaDestaque.push(soPreco(r))
    }
    out.push({
      tipo: 'prateleira',
      titulo: 'Prontas para levar',
      subtitulo: 'Com estoque agora',
      produtos: listaDestaque,
      destino: { tipo: 'nenhum', valor: '' },
    })
    out.push({
      tipo: 'prateleira',
      titulo: 'Perfumaria',
      produtos: montar(
        '',
        function (r) {
          return r.getString('segment') === 'perfumaria'
        },
        10,
      ),
      destino: { tipo: 'categoria', valor: 'perfume' },
    })
  }

  return e.json(200, { tier: tier, blocos: out, total_produtos: vivos.length })
})

// GET /backend/v1/app/looks?produto=<id> — looks que combinam com a peça
routerAdd('GET', '/backend/v1/app/looks', (e) => {
  const precoDo = function (r, tier) {
    const cents = Math.round(Number(r.getFloat('price') || 0) * 100)
    const appCents = Math.round(Number(r.getFloat('preco_app') || 0) * 100)
    const base = appCents > 0 ? appCents : cents
    if (tier !== 'revendedor') return base / 100
    const comDesconto = Math.round((base * 65) / 100)
    const costCents = Math.round(Number(r.getFloat('cost') || 0) * 100)
    if (costCents <= 0) return comDesconto / 100
    const piso = Math.ceil(costCents / (1 - 0.2))
    return (comDesconto < piso ? piso : comDesconto) / 100
  }
  let tier = 'varejo'
  const auth = e.request.header.get('Authorization') || ''
  if (auth.indexOf('Bearer ') === 0) {
    try {
      const u = $app.findAuthRecordByToken(auth.slice(7))
      if (u && u.getString('tier') === 'revendedor' && u.getBool('tier_approved'))
        tier = 'revendedor'
    } catch (_) {}
  }
  const q = e.request.url.query()
  const produtoId = String(q.get('produto') || '')

  let looks = []
  try {
    looks = $app.findRecordsByFilter('app_looks', '', 'ordem', 40, 0)
  } catch (_) {
    looks = []
  }

  const soPreco = function (r) {
    const base = r.getFloat('price')
    const appPreco = r.getFloat('preco_app')
    const cheio = appPreco > 0 ? appPreco : base
    return {
      id: r.id,
      name: r.getString('name'),
      category: r.getString('category'),
      price: precoDo(r, tier),
      price_varejo: Math.round(cheio * 100) / 100,
      image_url: r.getString('image_url') || null,
      sizes: r.getStringSlice('sizes'),
      colors: r.getString('colors') || '',
      stock: r.getFloat('stock'),
      available: r.getFloat('stock') > 0,
    }
  }

  const out = []
  for (let i = 0; i < looks.length; i++) {
    const l = looks[i]
    if (!l.getBool('ativo')) continue
    // se pediram look de uma peça, só devolve o que tem ela como âncora
    if (produtoId && l.getString('produto_ancora') !== produtoId) continue
    const ids = l.getStringSlice('produtos')
    const lista = []
    for (let k = 0; k < ids.length; k++) {
      try {
        const r = $app.findRecordById('products', ids[k])
        if (r.getBool('active') && r.getBool('no_app')) lista.push(soPreco(r))
      } catch (_) {}
    }
    if (!lista.length) continue
    out.push({
      id: l.id,
      nome: l.getString('nome'),
      descricao: l.getString('descricao'),
      imagem: l.getString('imagem') || null,
      ocasiao: l.getString('ocasiao'),
      ancora: l.getString('produto_ancora') || '',
      produtos: lista,
      // o look só vale se der para comprar: diz o total e se falta estoque
      preco_look:
        Math.round(
          lista.reduce(function (s, x) {
            return s + x.price
          }, 0) * 100,
        ) / 100,
      todo_disponivel: lista.every(function (x) {
        return x.available
      }),
    })
  }

  return e.json(200, { tier: tier, looks: out })
})

// POST /backend/v1/app/avisos — quero ser avisado de novidade nesta categoria
routerAdd('POST', '/backend/v1/app/avisos', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre na sua conta para receber avisos.')
  const body = e.requestInfo().body || {}
  const categoria = String(body.categoria || '').trim()
  if (!categoria) throw new BadRequestError('Informe a categoria.')

  let existente = null
  try {
    existente = $app.findFirstRecordByFilter('app_avisos', 'owner = {:o} && categoria = {:c}', {
      o: e.auth.id,
      c: categoria,
    })
  } catch (_) {
    existente = null
  }
  if (existente) {
    if (!existente.getBool('ativo')) {
      existente.set('ativo', true)
      $app.save(existente)
    }
    return e.json(200, { ok: true, ja_estava: true })
  }

  const col = $app.findCollectionByNameOrId('app_avisos')
  const r = new Record(col)
  r.set('owner', e.auth.id)
  r.set('categoria', categoria)
  r.set('ativo', true)
  r.set('phone_digits', String(e.auth.getString('phone') || '').replace(/\D/g, ''))
  $app.save(r)
  return e.json(201, { ok: true })
})

// GET /backend/v1/app/avisos — quais categorias ele já pediu
routerAdd('GET', '/backend/v1/app/avisos', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre na sua conta.')
  const meus = $app.findRecordsByFilter('app_avisos', 'owner = {:o}', '', 60, 0, { o: e.auth.id })
  const cats = []
  for (let i = 0; i < meus.length; i++) {
    if (meus[i].getBool('ativo')) cats.push(meus[i].getString('categoria'))
  }
  return e.json(200, { categorias: cats })
})
