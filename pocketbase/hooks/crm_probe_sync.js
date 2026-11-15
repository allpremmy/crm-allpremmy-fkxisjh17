// GET /backend/v1/crm/probe-sync — diagnostico do sync de status.
// Mostra se status_synced_at esta sendo gravado e por que a ordenacao nao avanca.
routerAdd('GET', '/backend/v1/crm/probe-sync', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  if (!esperado || k !== esperado) throw new ForbiddenError('Sem acesso.')

  const abertos = []
  try {
    const todos = $app.findRecordsByFilter('orders', '', '-placed_at', 20000, 0)
    for (let i = 0; i < todos.length; i++) {
      const st = todos[i].getString('status')
      if (st === 'entregue' || st === 'cancelado') continue
      if (!todos[i].getString('tiny_id')) continue
      abertos.push(todos[i])
    }
  } catch (_) {}

  const amostra = []
  let comData = 0
  let semData = 0
  for (let i = 0; i < abertos.length; i++) {
    const o = abertos[i]
    let sync = ''
    try {
      sync = String(o.getString('status_synced_at') || '')
    } catch (_) {
      sync = 'ERRO ao ler campo'
    }
    if (sync) comData++
    else semData++
    if (amostra.length < 10) {
      amostra.push({
        numero: o.getString('numero_tiny'),
        status: o.getString('status'),
        status_synced_at: sync,
        placed_at: String(o.getString('placed_at') || '').slice(0, 10),
      })
    }
  }

  // tenta gravar num pedido e reler, para provar que o campo aceita escrita
  let testeEscrita = null
  if (abertos.length) {
    const alvo = abertos[0]
    try {
      alvo.set('status_synced_at', new DateTime().string())
      $app.save(alvo)
      const relido = $app.findRecordById('orders', alvo.id)
      testeEscrita = {
        ok: true,
        numero: relido.getString('numero_tiny'),
        valor_gravado: String(relido.getString('status_synced_at') || '(vazio)'),
      }
    } catch (err) {
      testeEscrita = { ok: false, erro: String(err).slice(0, 200) }
    }
  }

  return e.json(200, {
    abertos_total: abertos.length,
    com_status_synced_at: comData,
    sem_status_synced_at: semData,
    amostra: amostra,
    teste_escrita: testeEscrita,
  })
})
