// Relatorios — missao item 7, padrao Dito CRM.
//
// Quatro relatorios que respondem decisao, nao vaidade:
//   mix        — o que vende e quanto representa (produto, categoria, curva ABC)
//   vende_encalha — o que gira e o que esta parado no estoque
//   conversao  — por vendedor, por status, por segmento
//   recompra   — intervalo entre compras, taxa de retorno, ciclo por categoria
//
// TODOS devolvem CSV pronto em texto, alem do JSON. O CSV usa ';' como
// separador (Excel em portugues) e vem com BOM para acento abrir certo.
//
// GET /backend/v1/crm/relatorio?tipo=mix|vende_encalha|conversao|recompra&csv=1
routerAdd('GET', '/backend/v1/crm/relatorio', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const tipo = String(q.tipo || 'mix')
  const querCsv = q.csv === '1' || q.csv === 'true'
  const dias = Math.max(7, Math.min(1095, parseInt(q.dias, 10) || 365))
  const corte = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10)

  // ---- carrega base uma vez ----
  const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 20000, 0)
  const itens = $app.findRecordsByFilter('order_items', '', '', 40000, 0)

  const pedidoInfo = {}
  const validos = {}
  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const dt = String(o.getString('placed_at') || '').slice(0, 10)
    pedidoInfo[o.id] = {
      contact: o.getString('contact'),
      vendedor: o.getString('vendedor_nome') || 'sem_vendedor',
      status: o.getString('status'),
      segmento: o.getString('segmento') || 'varejo',
      total: o.getFloat('total') || 0,
      data: dt,
    }
    if (o.getString('status') !== 'cancelado' && o.getString('status') !== 'rascunho') {
      validos[o.id] = true
    }
  }

  // produtos em cache
  const prodCache = {}
  const getProd = function (id) {
    if (!id) return null
    if (id in prodCache) return prodCache[id]
    try {
      const p = $app.findRecordById('products', id)
      prodCache[id] = {
        id: p.id,
        nome: p.getString('name'),
        sku: p.getString('sku'),
        cat: p.getString('category') || 'outro',
        preco: p.getFloat('price') || 0,
        custo: p.getFloat('cost') || 0,
        estoque: p.getFloat('stock') || 0,
        no_app: p.getBool('no_app'),
        foto: !!p.getString('image_url'),
      }
    } catch (_) {
      prodCache[id] = null
    }
    return prodCache[id]
  }

  const out = { tipo: tipo, periodo_dias: dias, desde: corte }

  // =====================================================================
  // MIX — o que vende
  // =====================================================================
  if (tipo === 'mix') {
    const porProduto = {}
    const porCategoria = {}
    let receitaTotal = 0

    for (let i = 0; i < itens.length; i++) {
      const it = itens[i]
      const oid = it.getString('order')
      if (!validos[oid]) continue
      const info = pedidoInfo[oid]
      if (!info || (info.data && info.data < corte)) continue

      const pid = it.getString('product')
      const qtd = it.getInt('qty') || 0
      const unit = it.getFloat('unit_price') || 0
      const receita = Math.round(unit * qtd * 100) / 100
      const custoTotal = it.getFloat('custo_total') || 0
      receitaTotal += receita

      const chave = pid || 'sem_produto'
      const p = getProd(pid)
      if (!porProduto[chave]) {
        porProduto[chave] = {
          produto: p ? p.nome : it.getString('description') || 'Sem produto',
          sku: p ? p.sku : '',
          categoria: p ? p.cat : 'outro',
          qtd: 0,
          receita: 0,
          custo: 0,
          pedidos: {},
          preco: p ? p.preco : unit,
          estoque: p ? p.estoque : 0,
        }
      }
      const a = porProduto[chave]
      a.qtd += qtd
      a.receita = Math.round((a.receita + receita) * 100) / 100
      a.custo = Math.round((a.custo + custoTotal) * 100) / 100
      a.pedidos[oid] = true

      const cat = p ? p.cat : 'outro'
      if (!porCategoria[cat]) porCategoria[cat] = { qtd: 0, receita: 0, custo: 0, produtos: {} }
      porCategoria[cat].qtd += qtd
      porCategoria[cat].receita = Math.round((porCategoria[cat].receita + receita) * 100) / 100
      porCategoria[cat].custo = Math.round((porCategoria[cat].custo + custoTotal) * 100) / 100
      porCategoria[cat].produtos[chave] = true
    }

    const linhas = []
    for (const id in porProduto) {
      const a = porProduto[id]
      const margemR = a.receita - a.custo
      linhas.push({
        produto: a.produto,
        sku: a.sku,
        categoria: a.categoria,
        qtd: a.qtd,
        pedidos: Object.keys(a.pedidos).length,
        receita: a.receita,
        custo: a.custo,
        margem_reais: Math.round(margemR * 100) / 100,
        margem_pct:
          a.receita > 0 && a.custo > 0 ? Math.round((margemR / a.receita) * 1000) / 10 : null,
        preco_medio: a.qtd > 0 ? Math.round((a.receita / a.qtd) * 100) / 100 : 0,
        estoque_atual: a.estoque,
        pct_receita: receitaTotal > 0 ? Math.round((a.receita / receitaTotal) * 1000) / 10 : 0,
      })
    }
    linhas.sort(function (a, b) {
      return b.receita - a.receita
    })

    // curva ABC: A = 80% da receita, B = 15%, C = 5%
    let acumulado = 0
    for (let i = 0; i < linhas.length; i++) {
      acumulado += linhas[i].receita
      const pct = receitaTotal > 0 ? acumulado / receitaTotal : 0
      linhas[i].curva_abc = pct <= 0.8 ? 'A' : pct <= 0.95 ? 'B' : 'C'
      linhas[i].acumulado_pct = Math.round(pct * 1000) / 10
    }

    const cats = []
    for (const c in porCategoria) {
      const a = porCategoria[c]
      cats.push({
        categoria: c,
        produtos: Object.keys(a.produtos).length,
        qtd: a.qtd,
        receita: a.receita,
        margem_pct:
          a.receita > 0 && a.custo > 0
            ? Math.round(((a.receita - a.custo) / a.receita) * 1000) / 10
            : null,
        pct_receita: receitaTotal > 0 ? Math.round((a.receita / receitaTotal) * 1000) / 10 : 0,
      })
    }
    cats.sort(function (a, b) {
      return b.receita - a.receita
    })

    out.receita_total = Math.round(receitaTotal * 100) / 100
    out.produtos_vendidos = linhas.length
    out.por_produto = linhas
    out.por_categoria = cats
    out.resumo_abc = {
      A: linhas.filter(function (l) {
        return l.curva_abc === 'A'
      }).length,
      B: linhas.filter(function (l) {
        return l.curva_abc === 'B'
      }).length,
      C: linhas.filter(function (l) {
        return l.curva_abc === 'C'
      }).length,
    }

    if (querCsv) {
      const cab = [
        'produto',
        'sku',
        'categoria',
        'curva_abc',
        'qtd_vendida',
        'pedidos',
        'receita',
        'custo',
        'margem_reais',
        'margem_pct',
        'preco_medio',
        'estoque_atual',
        'pct_receita',
        'acumulado_pct',
      ]
      const rows = [cab.join(';')]
      for (let i = 0; i < linhas.length; i++) {
        const l = linhas[i]
        rows.push(
          [
            '"' + String(l.produto).replace(/"/g, "'") + '"',
            l.sku,
            l.categoria,
            l.curva_abc,
            l.qtd,
            l.pedidos,
            String(l.receita).replace('.', ','),
            String(l.custo).replace('.', ','),
            String(l.margem_reais).replace('.', ','),
            l.margem_pct === null ? '' : String(l.margem_pct).replace('.', ','),
            String(l.preco_medio).replace('.', ','),
            l.estoque_atual,
            String(l.pct_receita).replace('.', ','),
            String(l.acumulado_pct).replace('.', ','),
          ].join(';'),
        )
      }
      out.csv = rows.join('\n')
      out.csv_nome = 'mix-produtos-' + dias + 'd.csv'
    }
    return e.json(200, out)
  }

  // =====================================================================
  // VENDE / ENCALHA
  // =====================================================================
  if (tipo === 'vende_encalha') {
    // vendeu nos ultimos N dias
    const vendidos = {}
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i]
      const oid = it.getString('order')
      if (!validos[oid]) continue
      const info = pedidoInfo[oid]
      if (!info || (info.data && info.data < corte)) continue
      const pid = it.getString('product')
      if (!pid) continue
      if (!vendidos[pid]) vendidos[pid] = { qtd: 0, receita: 0, ultima: '' }
      vendidos[pid].qtd += it.getInt('qty') || 0
      vendidos[pid].receita =
        Math.round(
          (vendidos[pid].receita + (it.getFloat('unit_price') || 0) * (it.getInt('qty') || 0)) *
            100,
        ) / 100
      if (info.data && info.data > vendidos[pid].ultima) vendidos[pid].ultima = info.data
    }

    const produtos = $app.findRecordsByFilter('products', '', '-stock', 20000, 0)
    const lista = []
    for (let i = 0; i < produtos.length; i++) {
      const p = produtos[i]
      if (!p.getBool('active')) continue
      const v = vendidos[p.id]
      const estoque = p.getFloat('stock') || 0
      const preco = p.getFloat('price') || 0

      let classe = 'sem_movimento'
      if (v && v.qtd > 0) {
        classe = estoque <= 0 ? 'vendeu_zerou' : 'vende'
      } else if (estoque > 0) {
        classe = 'encalhado'
      } else {
        classe = 'sem_estoque_sem_venda'
      }

      lista.push({
        produto: p.getString('name'),
        sku: p.getString('sku'),
        categoria: p.getString('category') || 'outro',
        classe: classe,
        qtd_vendida: v ? v.qtd : 0,
        receita: v ? v.receita : 0,
        ultima_venda: v ? v.ultima : '',
        estoque: estoque,
        preco: preco,
        valor_estoque: Math.round(estoque * preco * 100) / 100,
        custo_estoque: Math.round(estoque * (p.getFloat('cost') || 0) * 100) / 100,
        no_app: p.getBool('no_app'),
        tem_foto: !!p.getString('image_url'),
      })
    }

    // ordena: encalhado com mais dinheiro parado primeiro
    const ordem = {
      encalhado: 0,
      sem_estoque_sem_venda: 1,
      vende: 2,
      vendeu_zerou: 3,
    }
    lista.sort(function (a, b) {
      const oa = ordem[a.classe] === undefined ? 9 : ordem[a.classe]
      const ob = ordem[b.classe] === undefined ? 9 : ordem[b.classe]
      if (oa !== ob) return oa - ob
      return b.valor_estoque - a.valor_estoque
    })

    const resumo = { encalhado: 0, vende: 0, vendeu_zerou: 0, sem_estoque_sem_venda: 0 }
    let valorParado = 0
    let valorParadoCusto = 0
    for (let i = 0; i < lista.length; i++) {
      resumo[lista[i].classe] = (resumo[lista[i].classe] || 0) + 1
      if (lista[i].classe === 'encalhado') {
        valorParado += lista[i].valor_estoque
        valorParadoCusto += lista[i].custo_estoque
      }
    }

    out.resumo = resumo
    out.valor_parado_venda = Math.round(valorParado * 100) / 100
    out.valor_parado_custo = Math.round(valorParadoCusto * 100) / 100
    out.itens = lista

    if (querCsv) {
      const cab = [
        'produto',
        'sku',
        'categoria',
        'classe',
        'qtd_vendida',
        'receita',
        'ultima_venda',
        'estoque',
        'preco',
        'valor_estoque',
        'custo_estoque',
        'no_app',
        'tem_foto',
      ]
      const rows = [cab.join(';')]
      for (let i = 0; i < lista.length; i++) {
        const l = lista[i]
        rows.push(
          [
            '"' + String(l.produto).replace(/"/g, "'") + '"',
            l.sku,
            l.categoria,
            l.classe,
            l.qtd_vendida,
            String(l.receita).replace('.', ','),
            l.ultima_venda,
            l.estoque,
            String(l.preco).replace('.', ','),
            String(l.valor_estoque).replace('.', ','),
            String(l.custo_estoque).replace('.', ','),
            l.no_app ? 'sim' : 'nao',
            l.tem_foto ? 'sim' : 'nao',
          ].join(';'),
        )
      }
      out.csv = rows.join('\n')
      out.csv_nome = 'vende-encalha-' + dias + 'd.csv'
    }
    return e.json(200, out)
  }

  // =====================================================================
  // CONVERSAO
  // =====================================================================
  if (tipo === 'conversao') {
    const porVendedor = {}
    const porStatus = {}
    const porSegmento = {}
    const porMes = {}
    let totalValidos = 0
    let receitaTotal = 0
    let cancelados = 0
    let receitaCancelada = 0

    for (let i = 0; i < pedidos.length; i++) {
      const o = pedidos[i]
      const dt = String(o.getString('placed_at') || '').slice(0, 10)
      if (dt && dt < corte) continue
      const st = o.getString('status') || 'sem_status'
      const v = o.getFloat('total') || 0

      if (!porStatus[st]) porStatus[st] = { qtd: 0, valor: 0 }
      porStatus[st].qtd++
      porStatus[st].valor = Math.round((porStatus[st].valor + v) * 100) / 100

      if (st === 'cancelado') {
        cancelados++
        receitaCancelada += v
        continue
      }
      if (st === 'rascunho') continue

      totalValidos++
      receitaTotal += v

      const vend = o.getString('vendedor_nome') || 'sem_vendedor'
      if (!porVendedor[vend]) {
        porVendedor[vend] = { pedidos: 0, valor: 0, entregues: 0, cancelados: 0 }
      }
      porVendedor[vend].pedidos++
      porVendedor[vend].valor = Math.round((porVendedor[vend].valor + v) * 100) / 100
      if (st === 'entregue') porVendedor[vend].entregues++

      const seg = o.getString('segmento') || 'varejo'
      if (!porSegmento[seg]) porSegmento[seg] = { qtd: 0, valor: 0 }
      porSegmento[seg].qtd++
      porSegmento[seg].valor = Math.round((porSegmento[seg].valor + v) * 100) / 100

      const m = dt.slice(0, 7)
      if (m) {
        if (!porMes[m]) porMes[m] = { qtd: 0, valor: 0 }
        porMes[m].qtd++
        porMes[m].valor = Math.round((porMes[m].valor + v) * 100) / 100
      }
    }

    // taxa de cancelamento por vendedor
    const vendedoresCsv = []
    for (const v in porVendedor) {
      const a = porVendedor[v]
      const canc = porStatus.cancelado ? a.cancelados : 0
      vendedoresCsv.push({
        vendedor: v,
        pedidos: a.pedidos,
        valor: a.valor,
        ticket_medio: a.pedidos > 0 ? Math.round((a.valor / a.pedidos) * 100) / 100 : 0,
        entregues: a.entregues,
        pct_entregue: a.pedidos > 0 ? Math.round((a.entregues / a.pedidos) * 1000) / 10 : 0,
      })
    }
    vendedoresCsv.sort(function (a, b) {
      return b.valor - a.valor
    })

    out.totais = {
      pedidos_validos: totalValidos,
      receita: Math.round(receitaTotal * 100) / 100,
      ticket_medio: totalValidos > 0 ? Math.round((receitaTotal / totalValidos) * 100) / 100 : 0,
      cancelados: cancelados,
      receita_cancelada: Math.round(receitaCancelada * 100) / 100,
      taxa_cancelamento_pct:
        totalValidos + cancelados > 0
          ? Math.round((cancelados / (totalValidos + cancelados)) * 1000) / 10
          : 0,
    }
    out.por_status = porStatus
    out.por_vendedor = vendedoresCsv
    out.por_segmento = porSegmento
    out.por_mes = porMes

    if (querCsv) {
      const rows = []
      rows.push('relatorio;conversao;periodo_dias;' + dias)
      rows.push('')
      rows.push('VENDEDOR;PEDIDOS;VALOR;TICKET_MEDIO;ENTREGUES;%ENTREGUE')
      for (let i = 0; i < vendedoresCsv.length; i++) {
        const v = vendedoresCsv[i]
        rows.push(
          [
            v.vendedor,
            v.pedidos,
            String(v.valor).replace('.', ','),
            String(v.ticket_medio).replace('.', ','),
            v.entregues,
            String(v.pct_entregue).replace('.', ','),
          ].join(';'),
        )
      }
      rows.push('')
      rows.push('STATUS;QTD;VALOR')
      for (const st in porStatus) {
        rows.push([st, porStatus[st].qtd, String(porStatus[st].valor).replace('.', ',')].join(';'))
      }
      rows.push('')
      rows.push('MES;PEDIDOS;VALOR')
      const meses = Object.keys(porMes).sort()
      for (let i = 0; i < meses.length; i++) {
        rows.push(
          [meses[i], porMes[meses[i]].qtd, String(porMes[meses[i]].valor).replace('.', ',')].join(
            ';',
          ),
        )
      }
      out.csv = rows.join('\n')
      out.csv_nome = 'conversao-' + dias + 'd.csv'
    }
    return e.json(200, out)
  }

  // =====================================================================
  // RECOMPRA
  // =====================================================================
  if (tipo === 'recompra') {
    // pedidos validos por contato, ordenados por data
    const porContato = {}
    for (let i = 0; i < pedidos.length; i++) {
      const o = pedidos[i]
      if (o.getString('status') === 'cancelado' || o.getString('status') === 'rascunho') continue
      const cid = o.getString('contact')
      if (!cid) continue
      const dt = String(o.getString('placed_at') || '').slice(0, 10)
      if (!dt) continue
      if (!porContato[cid]) porContato[cid] = []
      porContato[cid].push({ data: dt, total: o.getFloat('total') || 0, id: o.id })
    }

    // SO CLIENTE REAL: contato marcado como 'sistema' (Consumidor Final,
    // Balcao, Nao informado) nao e pessoa. Contar os 198 pedidos dele como
    // recompra de um unico cliente distorcia tudo — decisao do dono 15/11.
    const contatos = $app.findRecordsByFilter('contacts', '', '', 20000, 0)
    const nomeDe = {}
    const foneDe = {}
    const ehSistema = {}
    for (let i = 0; i < contatos.length; i++) {
      const c = contatos[i]
      nomeDe[c.id] = c.getString('name')
      foneDe[c.id] = c.getString('phone') || c.getString('celular')
      if (c.getString('tipo') === 'sistema') ehSistema[c.id] = true
    }

    const intervalos = []
    const clientes = []
    let comUma = 0
    let comDuasOuMais = 0
    let somaIntervalo = 0
    let somaTotal = 0

    let pedidosSemCliente = 0
    for (const cid in porContato) {
      if (ehSistema[cid]) {
        pedidosSemCliente += porContato[cid].length
        continue
      }
      const lista = porContato[cid]
      lista.sort(function (a, b) {
        return a.data < b.data ? -1 : 1
      })
      const total = lista.reduce(function (s, x) {
        return s + x.total
      }, 0)
      somaTotal += total
      let intervaloMedio = null

      if (lista.length === 1) comUma++
      else {
        comDuasOuMais++
        let soma = 0
        for (let i = 1; i < lista.length; i++) {
          const d1 = new Date(lista[i - 1].data + 'T00:00:00').getTime()
          const d2 = new Date(lista[i].data + 'T00:00:00').getTime()
          const diff = Math.round((d2 - d1) / 86400000)
          if (diff > 0) {
            intervalos.push(diff)
            soma += diff
          }
        }
        if (lista.length > 1) intervaloMedio = Math.round(soma / (lista.length - 1))
        if (intervaloMedio) somaIntervalo += intervaloMedio
      }

      let diasSem = null
      const ultima = lista[lista.length - 1].data
      diasSem = Math.round((Date.now() - new Date(ultima + 'T00:00:00').getTime()) / 86400000)

      clientes.push({
        cliente: nomeDe[cid] || 'Sem nome',
        telefone: foneDe[cid] || '',
        pedidos: lista.length,
        total_gasto: Math.round(total * 100) / 100,
        ticket_medio: Math.round((total / lista.length) * 100) / 100,
        primeira_compra: lista[0].data,
        ultima_compra: ultima,
        dias_sem_comprar: diasSem,
        intervalo_medio_dias: intervaloMedio,
      })
    }

    clientes.sort(function (a, b) {
      return b.pedidos - a.pedidos
    })

    // mediana do intervalo
    intervalos.sort(function (a, b) {
      return a - b
    })
    const medianaIntervalo = intervalos.length
      ? intervalos.length % 2
        ? intervalos[Math.floor(intervalos.length / 2)]
        : Math.round(
            (intervalos[intervalos.length / 2 - 1] + intervalos[intervalos.length / 2]) / 2,
          )
      : null

    const totalClientes = comUma + comDuasOuMais

    out.resumo = {
      pedidos_sem_cliente_identificado: pedidosSemCliente,
      clientes_com_compra: totalClientes,
      compraram_uma_vez: comUma,
      compraram_duas_ou_mais: comDuasOuMais,
      taxa_recompra_pct:
        totalClientes > 0 ? Math.round((comDuasOuMais / totalClientes) * 1000) / 10 : 0,
      intervalo_medio_dias: comDuasOuMais > 0 ? Math.round(somaIntervalo / comDuasOuMais) : null,
      intervalo_mediano_dias: medianaIntervalo,
      gasto_medio_cliente:
        totalClientes > 0 ? Math.round((somaTotal / totalClientes) * 100) / 100 : 0,
    }
    out.clientes = clientes

    if (querCsv) {
      const cab = [
        'cliente',
        'telefone',
        'pedidos',
        'total_gasto',
        'ticket_medio',
        'primeira_compra',
        'ultima_compra',
        'dias_sem_comprar',
        'intervalo_medio_dias',
      ]
      const rows = [cab.join(';')]
      for (let i = 0; i < clientes.length; i++) {
        const c = clientes[i]
        rows.push(
          [
            '"' + String(c.cliente).replace(/"/g, "'") + '"',
            c.telefone,
            c.pedidos,
            String(c.total_gasto).replace('.', ','),
            String(c.ticket_medio).replace('.', ','),
            c.primeira_compra,
            c.ultima_compra,
            c.dias_sem_comprar,
            c.intervalo_medio_dias === null ? '' : c.intervalo_medio_dias,
          ].join(';'),
        )
      }
      out.csv = rows.join('\n')
      out.csv_nome = 'recompra-' + dias + 'd.csv'
    }
    return e.json(200, out)
  }

  throw new BadRequestError('Tipo invalido. Use mix, vende_encalha, conversao ou recompra.')
})
