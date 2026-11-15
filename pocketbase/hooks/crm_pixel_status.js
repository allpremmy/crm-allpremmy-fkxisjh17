// GET /backend/v1/crm/pixel-status — registra e consulta o resultado da última
// verificação do pixel, feita pelo navegador.
//
// POR QUE ASSIM: o site tem WAF (Azion) e bloqueia leitura de servidor (403).
// O navegador passa, então quem verifica é o agente (eu), pelo navegador, e
// grava o resultado aqui. Esta rota:
//   POST -> eu gravo o que vi no navegador
//   GET  -> qualquer pessoa (ou o dono) consulta o estado atual
//
// Assim o diagnóstico fica registrado e auditável, em vez de perdido na conversa.
routerAdd('POST', '/backend/v1/crm/pixel-status', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}

  let rec = null
  try {
    rec = $app.findFirstRecordByFilter('pixel_status', 'id != ""', {})
  } catch (_) {
    rec = null
  }
  if (!rec) rec = new Record($app.findCollectionByNameOrId('pixel_status'))

  if (body.pixel_id !== undefined) rec.set('pixel_id', String(body.pixel_id).slice(0, 40))
  if (body.conta !== undefined) rec.set('conta', String(body.conta).slice(0, 40))
  if (body.init_real !== undefined) rec.set('init_real', !!body.init_real)
  if (body.init_vazio !== undefined) rec.set('init_vazio', !!body.init_vazio)
  if (body.qtd_init !== undefined) rec.set('qtd_init', parseInt(body.qtd_init, 10) || 0)
  if (body.tem_pageview !== undefined) rec.set('tem_pageview', !!body.tem_pageview)
  if (body.tem_fbevents !== undefined) rec.set('tem_fbevents', !!body.tem_fbevents)
  if (body.pixels_na_conta !== undefined)
    rec.set('pixels_na_conta', parseInt(body.pixels_na_conta, 10) || 0)
  if (body.ultimo_disparo !== undefined)
    rec.set('ultimo_disparo', String(body.ultimo_disparo).slice(0, 40))
  if (body.veredito !== undefined) rec.set('veredito', String(body.veredito).slice(0, 300))
  if (body.proximo_passo !== undefined)
    rec.set('proximo_passo', String(body.proximo_passo).slice(0, 500))
  if (body.verificado_por !== undefined)
    rec.set('verificado_por', String(body.verificado_por).slice(0, 80))
  rec.set('verificado_em', new DateTime().string())

  $app.save(rec)

  return e.json(200, { ok: true, id: rec.id })
})

routerAdd('GET', '/backend/v1/crm/pixel-status', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  let rec = null
  try {
    rec = $app.findFirstRecordByFilter('pixel_status', 'id != ""', {})
  } catch (_) {
    rec = null
  }
  if (!rec) return e.json(200, { verificado: false })

  return e.json(200, {
    verificado: true,
    pixel_id: rec.getString('pixel_id'),
    conta: rec.getString('conta'),
    init_real: rec.getBool('init_real'),
    init_vazio: rec.getBool('init_vazio'),
    qtd_init: rec.getInt('qtd_init'),
    tem_pageview: rec.getBool('tem_pageview'),
    tem_fbevents: rec.getBool('tem_fbevents'),
    pixels_na_conta: rec.getInt('pixels_na_conta'),
    ultimo_disparo: rec.getString('ultimo_disparo'),
    veredito: rec.getString('veredito'),
    proximo_passo: rec.getString('proximo_passo'),
    verificado_em: String(rec.getString('verificado_em')).slice(0, 19),
    verificado_por: rec.getString('verificado_por'),
  })
})
