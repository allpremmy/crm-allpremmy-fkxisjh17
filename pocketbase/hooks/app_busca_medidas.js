// GET /backend/v1/app/medidas?categoria=camiseta — guia de medidas.
//
// O dossiê apontou o erro que mais gera devolução em moda: a tabela mostra a
// medida da PEÇA DEITADA e o cliente compara com o próprio corpo. Aqui a
// resposta traz as duas colunas e o método de conferir com uma peça que já
// veste bem — que é o que resolve de verdade.
routerAdd('GET', '/backend/v1/app/medidas', (e) => {
  const q = e.request.url.query()
  const categoria = String(q.get('categoria') || '').trim()
  // `produto` é opcional: quando o app manda o id da peça que o cliente está
  // olhando, a resposta prioriza a TABELA DAQUELE MODELO (a medida real da
  // AllPremmy, lida da ficha no Tiny) em vez da tabela genérica da categoria.
  // Isso resolve o caso da Gola Polo Aruba, que é slim e não segue a padrão.
  const produtoId = String(q.get('produto') || '').trim()

  const filtro = categoria ? 'categoria = {:c}' : ''
  const params = categoria ? { c: categoria } : {}
  const lista = $app.findRecordsByFilter('size_guides', filtro, 'categoria,ordem', 200, 0, params)

  const porCategoria = {}
  const cats = []
  for (let i = 0; i < lista.length; i++) {
    const g = lista[i]
    const cat = g.getString('categoria')
    if (!porCategoria[cat]) {
      porCategoria[cat] = []
      cats.push(cat)
    }
    porCategoria[cat].push({
      tamanho: g.getString('tamanho'),
      peca: {
        torax_cm: g.getFloat('torax_cm') || null,
        comprimento_cm: g.getFloat('comprimento_cm') || null,
        manga_cm: g.getFloat('manga_cm') || null,
        cintura_cm: g.getFloat('cintura_cm') || null,
        quadril_cm: g.getFloat('quadril_cm') || null,
      },
      corpo: {
        peito_min: g.getFloat('corpo_peito_min') || null,
        peito_max: g.getFloat('corpo_peito_max') || null,
        cintura_min: g.getFloat('corpo_cintura_min') || null,
        cintura_max: g.getFloat('corpo_cintura_max') || null,
      },
      observacao: g.getString('observacao'),
    })
  }

  // ---- tabela do MODELO da peça aberta (prioridade máxima) ----
  let modelo = null
  if (produtoId) {
    try {
      const p = $app.findRecordById('products', produtoId)
      const sku = String(p.getString('sku') || '').trim()
      const m = /^(.*?)-(\d{1,3})$/.exec(sku)
      const base = m ? m[1] : sku
      if (base) {
        const linhas = $app.findRecordsByFilter(
          'size_guides',
          'categoria = {:c}',
          'ordem',
          100,
          0,
          { c: 'modelo:' + base },
        )
        if (linhas.length) {
          const tabela = []
          for (let i = 0; i < linhas.length; i++) {
            const g = linhas[i]
            tabela.push({
              tamanho: g.getString('tamanho'),
              peca: {
                torax_cm: g.getFloat('torax_cm') || null,
                comprimento_cm: g.getFloat('comprimento_cm') || null,
                manga_cm: g.getFloat('manga_cm') || null,
              },
              observacao: g.getString('observacao'),
            })
          }
          modelo = {
            sku_base: base,
            nome: p.getString('name'),
            categoria: p.getString('category'),
            linhas: tabela,
            origem: 'cadastro Tiny (medida oficial do modelo)',
          }
        }
      }
    } catch (_) {
      modelo = null
    }
  }

  // ---- o que cada categoria ensina a medir ----
  // Sem isso a tabela é um monte de número: o cliente não sabe que a coluna
  // "cintura" da calça é medida com a peça fechada, deitada na mesa.
  const instrucao = {
    camiseta: [
      'Pegue uma camiseta que já veste bem em você e deite na mesa, sem esticar.',
      'Tórax: meça de axila a axila e MULTIPLIQUE POR 2.',
      'Comprimento: do ombro até a barra.',
      'Manga: da costura do ombro até o punho (manga longa).',
      'Se ficou entre dois tamanhos, escolha o MAIOR para camiseta e o menor para corpo atlético.',
    ],
    camisa: [
      'Use uma camisa que já veste bem, fechada e deitada na mesa.',
      'Tórax: de axila a axila × 2 — é a medida que decide o caimento.',
      'Comprimento: do ombro até a barra.',
      'Manga: da costura do ombro até o punho.',
      'Camisa social veste mais justa que camiseta: se estiver na dúvida, suba um tamanho.',
    ],
    calca: [
      'Deite a calça fechada na mesa e alise o cós.',
      'Cintura: meça o cós de ponta a ponta e MULTIPLIQUE POR 2.',
      'Quadril: meça na parte mais larga, 20 cm abaixo do cós, × 2.',
      'Comprimento: do cós até a barra, pela lateral.',
      'A numeração é a mesma da cintura em cm: calça 42 tem cós de 84 cm.',
    ],
    bermuda: [
      'Deite a bermuda fechada na mesa e alise o cós.',
      'Cintura: meça o cós de ponta a ponta e MULTIPLIQUE POR 2.',
      'Quadril: na parte mais larga, × 2.',
      'Comprimento: do cós até a barra, pela lateral.',
      'A numeração é a mesma da cintura em cm: bermuda 42 tem cós de 84 cm.',
    ],
    perfume: [
      'Não é roupa: aqui "tamanho" é o VOLUME do frasco.',
      '30 ml rende cerca de 300 borrifadas; 100 ml, cerca de 1.000.',
      'Aplicar 2 borrifadas (pescoço e pulso) dura de 6 a 8 horas.',
      'Fixação curta quase sempre é excesso de borrifada, não perfume fraco.',
    ],
  }

  const comoMedirPorCategoria = {}
  for (let i = 0; i < cats.length; i++) {
    comoMedirPorCategoria[cats[i]] = instrucao[cats[i]] || [
      'Deite a peça na mesa sem esticar e meça. Compare com uma peça que já veste bem.',
    ]
  }

  // medida que identifica o caimento por categoria (o que o cliente compara)
  const medidaPrincipal = {
    camiseta: 'torax',
    camisa: 'torax',
    calca: 'cintura',
    bermuda: 'cintura',
    perfume: 'volume',
  }

  return e.json(200, {
    categorias: cats,
    guias: porCategoria,
    // quando existe, esta é a tabela que o app mostra PRIMEIRO: é a medida
    // real da peça aberta, não a referência de mercado
    modelo: modelo,
    como_medir_por_categoria: comoMedirPorCategoria,
    medida_principal: medidaPrincipal,
    // o método geral, que serve de resumo no topo da tela
    como_medir: [
      'Pegue uma peça que já veste bem em você.',
      'Deite na mesa, sem esticar.',
      'Meça com fita métrica e anote.',
      'Compare com a coluna "peça" da tabela.',
      'Se ficou entre dois tamanhos, escolha o maior.',
    ],
    aviso:
      'A medida da peça é sempre a da roupa deitada — não é a medida do corpo. É por isso que muita gente erra o tamanho comprando pela tabela do corpo.',
    aviso_medidas:
      'Tabela de modelagem padrao do vestuario masculino. Se a peca que voce receber ficar fora da medida, a troca e por nossa conta.',
  })
})

// GET /backend/v1/app/busca?q=casamento — busca que entende OCASIÃO.
// "casamento" não é nome de produto; é intenção. Aqui o termo vira categoria
// e palavras-chave usando a tabela search_terms.
routerAdd('GET', '/backend/v1/app/busca', (e) => {
  const q = e.request.url.query()
  const termo = String(q.get('q') || '')
    .trim()
    .toLowerCase()
  let page = parseInt(q.get('page'), 10) || 1
  if (page < 1) page = 1
  let perPage = parseInt(q.get('perPage'), 10) || 24
  if (perPage > 60) perPage = 60

  if (!termo) return e.json(200, { termo: '', itens: [], total: 0 })

  // 1) o termo é uma OCASIÃO conhecida?
  let cats = []
  let palavras = []
  let ocasiao = ''
  try {
    const t = $app.findFirstRecordByFilter('search_terms', 'termo = {:t} && ativo = true', {
      t: termo,
    })
    ocasiao = t.getString('termo')
    cats = String(t.getString('categorias') || '')
      .split(',')
      .map(function (s) {
        return s.trim()
      })
      .filter(Boolean)
    palavras = String(t.getString('palavras') || '')
      .split(',')
      .map(function (s) {
        return s.trim().toLowerCase()
      })
      .filter(Boolean)
  } catch (_) {}

  // 2) normaliza o termo digitado (sem acento, minúsculo)
  const sem_accento = termo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const pedacos = sem_accento.split(' ').filter(function (p) {
    return p.length >= 2
  })

  // 3) percorre os produtos publicados
  const todos = $app.findRecordsByFilter('products', '', '-stock,name', 5000, 0)
  const achados = []
  for (let i = 0; i < todos.length; i++) {
    const r = todos[i]
    if (!r.getBool('active') || !r.getBool('no_app')) continue
    const nome = String(r.getString('name') || '').toLowerCase()
    const nomeNorm = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const cat = r.getString('category')
    const tags = String(r.getString('tags') || '').toLowerCase()

    let ponto = 0

    // ocasião: categoria casa = base forte
    if (ocasiao) {
      if (cats.length && cats.indexOf(cat) >= 0) ponto += 60
      for (let p = 0; p < palavras.length; p++) {
        if (nomeNorm.indexOf(palavras[p]) >= 0 || tags.indexOf(palavras[p]) >= 0) ponto += 25
      }
    }

    // nome: cada pedaço digitado que aparece soma
    for (let p = 0; p < pedacos.length; p++) {
      const ped = pedacos[p]
      if (nomeNorm.indexOf(ped) >= 0) ponto += 40
      else if (tags.indexOf(ped) >= 0) ponto += 20
      else if (String(r.getString('category') || '').indexOf(ped) >= 0) ponto += 30
      else if (nomeNorm.indexOf(ped) === 0) ponto += 20
    }

    // erro comum de digitação: 1 letra de diferença em palavra curta
    if (ponto === 0 && pedacos.length === 1 && pedacos[0].length >= 4) {
      const ped = pedacos[0]
      const partesNome = nomeNorm.split(/[\s\-]+/)
      for (let w = 0; w < partesNome.length; w++) {
        if (Math.abs(partesNome[w].length - ped.length) <= 1) {
          let dif = 0
          const menor = Math.min(partesNome[w].length, ped.length)
          for (let c = 0; c < menor && dif <= 1; c++) {
            if (partesNome[w].charAt(c) !== ped.charAt(c)) dif++
          }
          if (dif <= 1) {
            ponto += 25
            break
          }
        }
      }
    }

    if (ponto > 0) {
      // quem tem estoque aparece antes; desempate por preço
      achados.push({ rec: r, ponto: ponto + (r.getFloat('stock') > 0 ? 5 : 0) })
    }
  }

  achados.sort(function (a, b) {
    return b.ponto - a.ponto
  })

  const inicio = (page - 1) * perPage
  const fatia = achados.slice(inicio, inicio + perPage)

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

  const MARGEM_MIN = 0.2
  const precoDe = function (base, cost) {
    const cents = Math.round(Number(base || 0) * 100)
    if (tier !== 'revendedor') return cents / 100
    const comDesc = Math.round((cents * 65) / 100)
    const costCents = Math.round(Number(cost || 0) * 100)
    if (costCents <= 0) return comDesc / 100
    const piso = Math.ceil(costCents / (1 - MARGEM_MIN))
    return (comDesc < piso ? piso : comDesc) / 100
  }

  const itens = []
  for (let i = 0; i < fatia.length; i++) {
    const r = fatia[i].rec
    itens.push({
      id: r.id,
      name: r.getString('name'),
      category: r.getString('category'),
      segment: r.getString('segment'),
      price: precoDe(r.getFloat('price'), r.getFloat('cost')),
      price_varejo: Math.round(r.getFloat('price') * 100) / 100,
      image_url: r.getString('image_url') || null,
      stock: r.getFloat('stock'),
      available: r.getFloat('stock') > 0,
      relevancia: fatia[i].ponto,
    })
  }

  return e.json(200, {
    termo: termo,
    ocasiao: ocasiao,
    categorias_sugeridas: cats,
    total: achados.length,
    page: page,
    itens: itens,
  })
})
