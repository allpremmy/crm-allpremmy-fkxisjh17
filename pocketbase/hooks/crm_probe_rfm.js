// GET /backend/v1/crm/probe-rfm — confere o RFM contra a base real.
//
// A missao exige: "RFM conferido contra amostra manual". Esta rota devolve
// a distribuicao de compras por cliente e uma amostra de 10 contatos com os
// dados brutos, para eu conferir a mao se as notas fazem sentido.
routerAdd('GET', '/backend/v1/crm/probe-rfm', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  if (!esperado || k !== esperado) throw new ForbiddenError('Sem acesso.')

  const contatos = $app.findRecordsByFilter('contacts', '', '', 5000, 0)
  const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 5000, 0)

  // conta pedidos por contato (ignora cancelado)
  const porContato = {}
  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    if (o.getString('status') === 'cancelado') continue
    const cid = o.getString('contact')
    if (!cid) continue
    porContato[cid] = (porContato[cid] || 0) + 1
  }

  // distribuicao de compras por cliente
  const dist = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, '5+': 0 }
  let comCompra = 0
  for (let i = 0; i < contatos.length; i++) {
    const n = porContato[contatos[i].id] || 0
    if (n > 0) comCompra++
    if (n === 0) dist['0']++
    else if (n === 1) dist['1']++
    else if (n === 2) dist['2']++
    else if (n === 3) dist['3']++
    else if (n === 4) dist['4']++
    else dist['5+']++
  }

  // amostra de 10 contatos que compraram, com os dados que geram a nota
  const amostra = []
  for (let i = 0; i < contatos.length && amostra.length < 10; i++) {
    const c = contatos[i]
    const n = porContato[c.id] || 0
    if (!n) continue
    amostra.push({
      nome: c.getString('name').slice(0, 40),
      pedidos: n,
      total_gasto: c.getFloat('total_gasto'),
      ticket_medio: c.getFloat('ticket_medio'),
      dias_sem_comprar: c.getInt('dias_sem_comprar'),
      rfm: c.getString('rfm_score'),
      segmento: c.getString('rfm_segmento'),
      cashback: c.getFloat('cashback_saldo'),
    })
  }

  // distribuicao de segmentos
  const segs = {}
  for (let i = 0; i < contatos.length; i++) {
    const s = contatos[i].getString('rfm_segmento') || 'nao_calculado'
    segs[s] = (segs[s] || 0) + 1
  }

  return e.json(200, {
    total_contatos: contatos.length,
    total_pedidos: pedidos.length,
    com_compra: comCompra,
    distribuicao_compras: dist,
    segmentos: segs,
    amostra: amostra,
  })
})
