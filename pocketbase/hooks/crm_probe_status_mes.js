// GET /backend/v1/crm/probe-status-mes — cruza status x mes no CRM.
//
// MOTIVO: o dono ve no painel do Tiny "13 enviados" e "13 cancelados". O CRM
// tem 27 enviados e 19 cancelados no acumulado de 2026. A diferenca quase
// certamente e o filtro de periodo da tela do Tiny. Esta rota mostra quantos
// pedidos ha em cada status, mes a mes, para identificar qual janela bate.
routerAdd('GET', '/backend/v1/crm/probe-status-mes', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  if (!esperado || k !== esperado) throw new ForbiddenError('Sem acesso.')

  const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 20000, 0)

  const porMes = {}
  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const dt = String(o.getString('placed_at') || '').slice(0, 10)
    const mes = dt.slice(0, 7) || 'sem_data'
    const st = o.getString('status') || 'sem_status'
    if (!porMes[mes]) porMes[mes] = {}
    porMes[mes][st] = (porMes[mes][st] || 0) + 1
  }

  // ultimos 30 dias
  const corte30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
  let env30 = 0
  let can30 = 0
  let ent30 = 0
  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const dt = String(o.getString('placed_at') || '').slice(0, 10)
    if (!dt || dt < corte30) continue
    const st = o.getString('status')
    if (st === 'enviado') env30++
    else if (st === 'cancelado') can30++
    else if (st === 'entregue') ent30++
  }

  // mes atual (novembro)
  const hoje = new Date()
  const mesAtual = hoje.toISOString().slice(0, 7)
  const doMesAtual = porMes[mesAtual] || {}

  // distribuicao dos enviados e cancelados por data (lista curta)
  const enviados = []
  const cancelados = []
  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const st = o.getString('status')
    if (st !== 'enviado' && st !== 'cancelado') continue
    const item = {
      numero: o.getString('numero_tiny'),
      data: String(o.getString('placed_at') || '').slice(0, 10),
      valor: o.getFloat('total') || 0,
      situacao_tiny: o.getInt('situacao_tiny'),
    }
    if (st === 'enviado' && enviados.length < 40) enviados.push(item)
    if (st === 'cancelado' && cancelados.length < 40) cancelados.push(item)
  }

  return e.json(200, {
    por_mes: porMes,
    ultimos_30_dias: { enviado: env30, cancelado: can30, entregue: ent30 },
    mes_atual: { mes: mesAtual, por_status: doMesAtual },
    enviados: enviados,
    cancelados: cancelados,
    observacao:
      'Compare ultimos_30_dias e mes_atual com o numero que aparece no painel do Tiny para saber qual filtro ele usa.',
  })
})
