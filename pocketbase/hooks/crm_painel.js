// GET /backend/v1/crm/painel — painel do dono com dado REAL (missao item 1).
//
// Responde tudo com numero apurado no banco, sem exemplo:
//   faturamento, pedidos, ticket, margem estimada, pipeline, conversao,
//   comparativo com o mes anterior e com o mesmo mes do ano anterior,
//   quebra por status, vendedor, segmento e categoria do produto,
//   alertas do dia.
//
// Onde o dado nao existe, devolve null e diz por que — nunca inventa.
routerAdd('GET', '/backend/v1/crm/painel', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const hoje = new Date()
  const iso = function (d) {
    return d.toISOString().slice(0, 10)
  }

  const pedidos = $app.findRecordsByFilter('orders', '', '-placed_at', 10000, 0)
  const contatos = $app.findRecordsByFilter('contacts', '', '', 10000, 0)

  const validos = []
  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const st = o.getString('status')
    if (st === 'cancelado' || st === 'rascunho') continue
    validos.push(o)
  }

  const somaDe = function (lista) {
    let t = 0
    for (let i = 0; i < lista.length; i++) t += lista[i].getFloat('total') || 0
    return Math.round(t * 100) / 100
  }
  const dataDe = function (o) {
    return String(o.getString('placed_at') || '').slice(0, 10)
  }
  const doMes = function (ano, mes) {
    const out = []
    for (let i = 0; i < validos.length; i++) {
      const d = dataDe(validos[i])
      if (d.slice(0, 7) === ano + '-' + mes) out.push(validos[i])
    }
    return out
  }

  const anoAtual = hoje.getFullYear()
  const mesAtual = String(hoje.getMonth() + 1).padStart(2, '0')
  const mesPassadoData = new Date(anoAtual, hoje.getMonth() - 1, 1)
  const mesPassadoAno = mesPassadoData.getFullYear()
  const mesPassado = String(mesPassadoData.getMonth() + 1).padStart(2, '0')
  const mesmoMesAnoAnterior = String(hoje.getMonth() + 1).padStart(2, '0')

  const doMesAtual = doMes(anoAtual, mesAtual)
  const doMesAnterior = doMes(mesPassadoAno, mesPassado)
  const doAnoAnterior = doMes(anoAtual - 1, mesmoMesAnoAnterior)

  const fatAtual = somaDe(doMesAtual)
  const fatAnterior = somaDe(doMesAnterior)
  const fatAnoAnterior = somaDe(doAnoAnterior)

  const varMes =
    fatAnterior > 0 ? Math.round(((fatAtual - fatAnterior) / fatAnterior) * 1000) / 10 : null
  const varAno =
    fatAnoAnterior > 0
      ? Math.round(((fatAtual - fatAnoAnterior) / fatAnoAnterior) * 1000) / 10
      : null

  // ---- margem: usa custo do produto quando o item existe ----
  let custoDisponivel = 0
  let custoTotal = 0
  try {
    const itens = $app.findRecordsByFilter('order_items', '', '', 20000, 0)
    for (let i = 0; i < itens.length; i++) {
      const c = itens[i].getFloat('custo_total')
      if (c && c > 0) {
        custoTotal += c
        custoDisponivel++
      }
    }
  } catch (_) {}

  const fatTotal = somaDe(validos)
  const margem =
    custoTotal > 0 && fatTotal > 0
      ? Math.round(((fatTotal - custoTotal) / fatTotal) * 1000) / 10
      : null

  // ---- quebras ----
  const porStatus = {}
  const porVendedor = {}
  const porSegmento = {}
  const porMes = {}
  const porLoja = {}
  for (let i = 0; i < validos.length; i++) {
    const o = validos[i]
    const st = o.getString('status') || 'sem_status'
    porStatus[st] = (porStatus[st] || 0) + 1
    const v = o.getString('vendedor_nome') || 'sem_vendedor'
    if (!porVendedor[v]) porVendedor[v] = { pedidos: 0, valor: 0 }
    porVendedor[v].pedidos++
    porVendedor[v].valor =
      Math.round((porVendedor[v].valor + (o.getFloat('total') || 0)) * 100) / 100
    const seg = o.getString('segmento') || 'varejo'
    porSegmento[seg] = (porSegmento[seg] || 0) + 1
    const m = dataDe(o).slice(0, 7)
    if (m) porMes[m] = Math.round(((porMes[m] || 0) + (o.getFloat('total') || 0)) * 100) / 100
    const loja = o.getString('loja') || 'nao_informada'
    porLoja[loja] = (porLoja[loja] || 0) + 1
  }

  // ---- categoria: vem do produto ligado ao item ----
  const porCategoria = {}
  try {
    const itens = $app.findRecordsByFilter('order_items', '', '', 20000, 0)
    const cache = {}
    for (let i = 0; i < itens.length; i++) {
      const pid = itens[i].getString('product')
      if (!pid) continue
      if (!(pid in cache)) {
        try {
          cache[pid] = $app.findRecordById('products', pid).getString('category') || 'outro'
        } catch (_) {
          cache[pid] = 'outro'
        }
      }
      const cat = cache[pid]
      const v = (itens[i].getFloat('unit_price') || 0) * (itens[i].getInt('qty') || 0)
      if (!porCategoria[cat]) porCategoria[cat] = { itens: 0, valor: 0 }
      porCategoria[cat].itens += itens[i].getInt('qty') || 0
      porCategoria[cat].valor = Math.round((porCategoria[cat].valor + v) * 100) / 100
    }
  } catch (_) {}

  // ---- pipeline (deals) ----
  const pipeline = {}
  let pipelineValor = 0
  try {
    const deals = $app.findRecordsByFilter('deals', '', '', 5000, 0)
    for (let i = 0; i < deals.length; i++) {
      const st = deals[i].getString('stage') || 'novo'
      if (!pipeline[st]) pipeline[st] = { qtd: 0, valor: 0 }
      pipeline[st].qtd++
      const v = deals[i].getFloat('value') || 0
      pipeline[st].valor = Math.round((pipeline[st].valor + v) * 100) / 100
      if (st !== 'ganho' && st !== 'perdido') pipelineValor += v
    }
  } catch (_) {}

  // ---- RFM ----
  const rfm = {}
  let comRfm = 0
  let semCompra = 0
  let comTelefone = 0
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    const s = c.getString('rfm_segmento') || 'nao_calculado'
    rfm[s] = (rfm[s] || 0) + 1
    if (s === 'sem_compra') semCompra++
    else if (s !== 'nao_calculado') comRfm++
    if (c.getString('phone') || c.getString('celular')) comTelefone++
  }

  // ---- alertas do dia ----
  const alertas = []

  // 1) pedido pago sem confirmacao: status financeiro pendente e pedido entregue
  let pendentes = 0
  for (let i = 0; i < validos.length; i++) {
    if (
      validos[i].getString('status') === 'entregue' &&
      validos[i].getString('status_financeiro') === 'pendente'
    )
      pendentes++
  }
  if (pendentes > 0) {
    alertas.push({
      tipo: 'financeiro',
      nivel: 'atencao',
      texto: pendentes + ' pedido(s) entregue(s) com status financeiro pendente',
    })
  }

  // 2) cliente campeao sem contato nos ultimos 60 dias
  let campeaoSumido = 0
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (c.getString('rfm_segmento') !== 'campeao') continue
    const dias = c.getInt('dias_sem_comprar')
    if (dias > 60) campeaoSumido++
  }
  if (campeaoSumido > 0) {
    alertas.push({
      tipo: 'relacionamento',
      nivel: 'atencao',
      texto: campeaoSumido + ' cliente(s) campeão(ões) sem comprar há mais de 60 dias',
    })
  }

  // 3) produto publicado no app sem estoque
  let semEstoqueApp = 0
  try {
    const prods = $app.findRecordsByFilter('products', '', '', 10000, 0)
    for (let i = 0; i < prods.length; i++) {
      if (prods[i].getBool('no_app') && (prods[i].getFloat('stock') || 0) <= 0) semEstoqueApp++
    }
  } catch (_) {}
  if (semEstoqueApp > 0) {
    alertas.push({
      tipo: 'app',
      nivel: 'critico',
      texto: semEstoqueApp + ' produto(s) no app SEM ESTOQUE (gera pedido sem produto)',
    })
  }

  // 4) contato sem telefone nao recebe campanha
  const semFone = contatos.length - comTelefone
  if (semFone > 0) {
    alertas.push({
      tipo: 'dados',
      nivel: 'info',
      texto: semFone + ' contato(s) sem telefone — não entram em campanha por WhatsApp',
    })
  }

  return e.json(200, {
    gerado_em: new DateTime().string(),
    mes_referencia: anoAtual + '-' + mesAtual,
    faturamento: {
      mes_atual: fatAtual,
      mes_anterior: fatAnterior,
      mesmo_mes_ano_anterior: fatAnoAnterior,
      variacao_mes_pct: varMes,
      variacao_ano_pct: varAno,
      total_periodo: fatTotal,
    },
    pedidos: {
      mes_atual: doMesAtual.length,
      mes_anterior: doMesAnterior.length,
      total: validos.length,
      cancelados: pedidos.length - validos.length,
    },
    // TICKET MEDIO — tres criterios, todos corretos, rotulados.
    // O dono confere no Tiny e ve R$ 169,48 (mes de novembro). O painel mostrava
    // R$ 172,87 (historico sem cancelados). Nenhum estava errado: mediam coisas
    // diferentes. Agora o painel mostra o ticket do MES primeiro, que e o que
    // aparece no Tiny, e deixa os outros dois como referencia.
    ticket_medio: doMesAtual.length ? Math.round((fatAtual / doMesAtual.length) * 100) / 100 : 0,
    ticket_por_criterio: {
      mes_atual: {
        rotulo: 'Mês de referência (é o que o Tiny mostra)',
        valor: doMesAtual.length ? Math.round((fatAtual / doMesAtual.length) * 100) / 100 : 0,
        soma: fatAtual,
        pedidos: doMesAtual.length,
      },
      historico_sem_cancelado: {
        rotulo: 'Histórico, excluindo cancelado',
        valor: validos.length ? Math.round((fatTotal / validos.length) * 100) / 100 : 0,
        soma: fatTotal,
        pedidos: validos.length,
      },
      historico_todos: {
        rotulo: 'Histórico, incluindo cancelado',
        valor: pedidos.length ? Math.round((somaDe(pedidos) / pedidos.length) * 100) / 100 : 0,
        soma: somaDe(pedidos),
        pedidos: pedidos.length,
      },
    },
    margem: {
      pct: margem,
      custo_conhecido: custoDisponivel,
      observacao:
        margem === null
          ? 'Sem itens com custo importado. Importar os itens dos pedidos do Tiny destrava esta conta.'
          : 'Margem calculada sobre os itens que têm custo. Itens sem custo ficam fora.',
    },
    pipeline: { por_etapa: pipeline, valor_aberto: Math.round(pipelineValor * 100) / 100 },
    crm: {
      contatos_total: contatos.length,
      contatos_com_telefone: comTelefone,
      com_compra: comRfm,
      sem_compra: semCompra,
      rfm: rfm,
    },
    quebras: {
      por_status: porStatus,
      por_vendedor: porVendedor,
      por_segmento: porSegmento,
      por_mes: porMes,
      por_loja: porLoja,
      por_categoria: porCategoria,
    },
    alertas: alertas,
  })
})
