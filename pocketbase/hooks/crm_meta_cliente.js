// GET /backend/v1/crm/meta-cliente — acompanhamento da META do dono:
// "todas as vendas registradas com cliente cadastrado" (prioridade 15/11/2026).
//
// O que a rota mede, por mes:
//   - quantos pedidos tem cliente real (nao "Consumidor Final")
//   - quantos sao sem identificacao
//   - percentual de identificacao (a meta e 100%)
//   - quanto de faturamento esta fora da base de clientes
//
// E lista as vendas sem cliente para o dono corrigir no Tiny, com data, valor
// e numero do pedido — para achar rapido la.
//
// IMPORTANTE: nao inventa dado. Pedido sem contato ou com contato de sistema
// e contado como "sem identificacao".
routerAdd('GET', '/backend/v1/crm/meta-cliente', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 20000, 0)
  const contatos = $app.findRecordsByFilter('contacts', '', '', 20000, 0)

  // indice: contato e de sistema?
  const ehSistema = {}
  const nomeDe = {}
  const foneDe = {}
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (c.getString('tipo') === 'sistema') ehSistema[c.id] = true
    nomeDe[c.id] = c.getString('name')
    foneDe[c.id] = c.getString('phone') || c.getString('celular')
  }

  const porMes = {}
  const semCliente = []
  let totalPedidos = 0
  let totalComCliente = 0
  let totalSemCliente = 0
  let valorSemCliente = 0
  let valorComCliente = 0

  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    if (o.getString('status') === 'cancelado' || o.getString('status') === 'rascunho') continue

    const dt = String(o.getString('placed_at') || '').slice(0, 10)
    const mes = dt.slice(0, 7) || 'sem_data'
    const valor = o.getFloat('total') || 0
    const cid = o.getString('contact')

    const identificado = !!cid && !ehSistema[cid]

    totalPedidos++
    if (!porMes[mes]) {
      porMes[mes] = { com_cliente: 0, sem_cliente: 0, valor_com: 0, valor_sem: 0, total: 0 }
    }
    porMes[mes].total++

    if (identificado) {
      totalComCliente++
      valorComCliente += valor
      porMes[mes].com_cliente++
      porMes[mes].valor_com = Math.round((porMes[mes].valor_com + valor) * 100) / 100
    } else {
      totalSemCliente++
      valorSemCliente += valor
      porMes[mes].sem_cliente++
      porMes[mes].valor_sem = Math.round((porMes[mes].valor_sem + valor) * 100) / 100

      if (semCliente.length < 200) {
        semCliente.push({
          numero: o.getString('numero_tiny'),
          data: dt,
          valor: Math.round(valor * 100) / 100,
          vendedor: o.getString('vendedor_nome') || 'sem vendedor',
          contato: cid ? nomeDe[cid] || 'sistema' : '(vazio)',
          motivo: !cid ? 'pedido sem contato' : 'contato é Consumidor Final / sistema',
        })
      }
    }
  }

  // ordena os meses
  const meses = Object.keys(porMes).sort()
  const serie = []
  for (let i = 0; i < meses.length; i++) {
    const m = meses[i]
    const a = porMes[m]
    serie.push({
      mes: m,
      total: a.total,
      com_cliente: a.com_cliente,
      sem_cliente: a.sem_cliente,
      pct_identificado: a.total > 0 ? Math.round((a.com_cliente / a.total) * 1000) / 10 : 0,
      valor_com: a.valor_com,
      valor_sem: a.valor_sem,
    })
  }

  // ordena as vendas sem cliente: mais recente primeiro
  semCliente.sort(function (a, b) {
    return a.data < b.data ? 1 : -1
  })

  const pct = totalPedidos > 0 ? Math.round((totalComCliente / totalPedidos) * 1000) / 10 : 0

  return e.json(200, {
    meta: 'Todas as vendas com cliente cadastrado',
    prioridade_definida_em: '2026-11-15',
    hoje: {
      pedidos: totalPedidos,
      com_cliente: totalComCliente,
      sem_cliente: totalSemCliente,
      pct_identificado: pct,
      falta_para_meta_pct: Math.round((100 - pct) * 10) / 10,
      valor_com_cliente: Math.round(valorComCliente * 100) / 100,
      valor_sem_cliente: Math.round(valorSemCliente * 100) / 100,
      pct_valor_fora_base:
        valorComCliente + valorSemCliente > 0
          ? Math.round((valorSemCliente / (valorComCliente + valorSemCliente)) * 1000) / 10
          : 0,
    },
    por_mes: serie,
    vendas_sem_cliente: semCliente,
    observacao:
      pct >= 100
        ? 'Meta atingida: todas as vendas do período têm cliente identificado.'
        : 'Cada venda sem cliente é um consumidor que não entra em RFM, campanha, agenda nem cashback. Corrigir no Tiny pelo número do pedido.',
  })
})
