// GET /backend/v1/crm/pedidos-abertos — lista os pedidos fora de estado final.
//
// POR QUE: o dono tem 26 pedidos que nao estao em 'entregue' nem 'cancelado'.
// Cada um e um cliente esperando ou um pedido esquecido no status. Sem lista
// com nome, data e dias parado, ninguem consegue agir.
//
// Devolve, por pedido: numero, cliente, telefone, data, valor, status atual,
// status anterior (se mudou), dias desde a compra e dias desde a ultima
// conferencia no Tiny.
routerAdd('GET', '/backend/v1/crm/pedidos-abertos', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 20000, 0)
  const contatoCache = {}
  const hoje = Date.now()

  const lista = []
  const porStatus = {}
  let valorParado = 0
  let semContato = 0

  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const st = o.getString('status')
    if (st === 'entregue' || st === 'cancelado') continue

    const cid = o.getString('contact')
    let nome = ''
    let fone = ''
    if (cid) {
      if (!(cid in contatoCache)) {
        try {
          const c = $app.findRecordById('contacts', cid)
          contatoCache[cid] = {
            nome: c.getString('name'),
            fone: c.getString('phone') || c.getString('celular'),
            sistema: c.getString('tipo') === 'sistema',
          }
        } catch (_) {
          contatoCache[cid] = null
        }
      }
      const c = contatoCache[cid]
      if (c) {
        nome = c.nome
        fone = c.fone
        if (c.sistema) nome = nome + ' (sem cliente)'
      }
    }
    if (!cid) semContato++

    const dt = String(o.getString('placed_at') || '').slice(0, 10)
    const diasCompra = dt
      ? Math.round((hoje - new Date(dt + 'T00:00:00').getTime()) / 86400000)
      : null

    let diasSemSync = null
    try {
      const syn = o.getDateTime('status_synced_at')
      if (syn && !syn.isZero()) {
        diasSemSync = Math.round((hoje - syn.time().unix() * 1000) / 86400000)
      }
    } catch (_) {}

    const valor = o.getFloat('total') || 0
    valorParado += valor
    porStatus[st] = (porStatus[st] || 0) + 1

    // urgencia: pedido antigo parado em status inicial é o caso ruim
    let urgencia = 'normal'
    if (diasCompra !== null && diasCompra > 15) urgencia = 'atencao'
    if (diasCompra !== null && diasCompra > 30) urgencia = 'critico'

    lista.push({
      numero: o.getString('numero_tiny'),
      cliente: nome || '(sem nome)',
      telefone: fone,
      data: dt,
      dias_desde_compra: diasCompra,
      valor: Math.round(valor * 100) / 100,
      status: st,
      status_anterior: o.getString('status_anterior') || '',
      dias_sem_conferir: diasSemSync,
      urgencia: urgencia,
      canal: o.getString('channel') || 'loja',
    })
  }

  // mais antigo primeiro (o que está parado há mais tempo)
  lista.sort(function (a, b) {
    return (b.dias_desde_compra || 0) - (a.dias_desde_compra || 0)
  })

  const criticos = lista.filter(function (x) {
    return x.urgencia === 'critico'
  })
  const atencao = lista.filter(function (x) {
    return x.urgencia === 'atencao'
  })

  return e.json(200, {
    total: lista.length,
    por_status: porStatus,
    valor_parado: Math.round(valorParado * 100) / 100,
    pedidos_sem_contato: semContato,
    criticos_30mais_dias: criticos.length,
    atencao_15a30_dias: atencao.length,
    lista: lista,
  })
})
