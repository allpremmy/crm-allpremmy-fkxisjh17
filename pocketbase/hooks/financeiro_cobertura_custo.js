// GET /backend/v1/financeiro/cobertura-custo — quantos produtos têm custo?
//
// POR QUE EXISTE: o Financeiro levantou em 24/11/2026 que **só 13,2% dos SKUs
// têm custo na ficha** (454 de 3.446). Isso muda tudo: sem custo não existe
// CMV, e sem CMV não existe DRE — só um controle de despesa com lucro inflado.
//
// A pergunta que o dono fez foi "como lanço conta a pagar no Tiny para emitir a
// DRE?". A resposta honesta é: **categoria de despesa não resolve enquanto o
// custo do produto estiver vazio.** Esta rota mede isso no banco de verdade.
//
// Devolve a cobertura por categoria e por segmento, para saber onde atacar
// primeiro — não adianta preencher custo de acessório se a camiseta é 36% da
// receita.
routerAdd('GET', '/backend/v1/financeiro/cobertura-custo', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const prods = []
  try {
    const lista = $app.findRecordsByFilter('products', '', '', 6000, 0)
    for (let i = 0; i < lista.length; i++) prods.push(lista[i])
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 140) })
  }

  const total = prods.length
  let comCusto = 0
  let semCusto = 0
  let semCustoComEstoque = 0

  const porCategoria = {}
  const semCustoLista = []
  let valorEstoqueSemCusto = 0

  for (let i = 0; i < total; i++) {
    const p = prods[i]
    const custo = p.getFloat('cost') || 0
    const estoque = p.getFloat('stock') || 0
    const preco = p.getFloat('price') || 0
    const cat = String(p.getString('category') || 'sem categoria')
    const sku = String(p.getString('sku') || '')

    if (!porCategoria[cat]) porCategoria[cat] = { total: 0, com_custo: 0, sem_custo: 0 }
    porCategoria[cat].total++

    if (custo > 0) {
      comCusto++
      porCategoria[cat].com_custo++
    } else {
      semCusto++
      porCategoria[cat].sem_custo++
      if (estoque > 0) {
        semCustoComEstoque++
        valorEstoqueSemCusto += estoque * preco
      }
      if (semCustoLista.length < 40) {
        semCustoLista.push({
          sku: sku,
          nome: String(p.getString('name') || '').slice(0, 40),
          categoria: cat,
          estoque: estoque,
          preco: preco,
        })
      }
    }
  }

  const cats = Object.keys(porCategoria)
    .map((c) => ({
      categoria: c,
      total: porCategoria[c].total,
      com_custo: porCategoria[c].com_custo,
      sem_custo: porCategoria[c].sem_custo,
      cobertura_pct: porCategoria[c].total
        ? Math.round((porCategoria[c].com_custo / porCategoria[c].total) * 1000) / 10
        : 0,
    }))
    .sort((a, b) => b.sem_custo - a.sem_custo)

  const cobertura = total ? Math.round((comCusto / total) * 1000) / 10 : 0

  return e.json(200, {
    ok: true,
    total_produtos: total,
    com_custo: comCusto,
    sem_custo: semCusto,
    cobertura_pct: cobertura,
    sem_custo_com_estoque: semCustoComEstoque,
    valor_venda_estoque_sem_custo: Math.round(valorEstoqueSemCusto * 100) / 100,
    por_categoria: cats,
    amostra_sem_custo: semCustoLista,
    diagnostico: {
      cobre_dre: cobertura >= 90,
      mensagem:
        cobertura >= 90
          ? 'Custo coberto em ' + cobertura + '% dos produtos: a DRE pode ser montada.'
          : 'Só ' +
            cobertura +
            '% dos produtos têm custo. Sem custo não existe CMV, e sem CMV a DRE mostra lucro inflado. ' +
            'Preencher custo vem ANTES de lançar conta a pagar.',
      como_preencher:
        'O custo vem do ERP (Tiny) na ficha do produto, campo `custos`. Rode a importação completa: POST /backend/v1/tiny/importar-completo?modo=completo',
    },
  })
})
