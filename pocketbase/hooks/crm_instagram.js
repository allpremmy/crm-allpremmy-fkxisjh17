// Instagram no CRM — sincronizacao e leitura (missao 1).
//
// COMO FUNCIONA: eu (JARVIS) leio as conversas pelo conector do Instagram e
// gravo no CRM por esta rota. O CRM nao tem token do Instagram guardado — isso
// evita mais uma credencial para vazar. Quem alimenta e o agente.
//
// Rotas:
//   POST /crm/instagram/sincronizar   -> grava conversas e mensagens recebidas
//   GET  /crm/instagram/painel        -> o que precisa de resposta AGORA
//   GET  /crm/instagram/conversas     -> lista paginada
//   POST /crm/instagram/marcar        -> marca respondida / em atendimento
//
// A JANELA DE 24H e a regra da Meta: so se pode responder livremente ate 24h
// depois da ultima mensagem do cliente. Depois disso, so com mensagem paga.
// O painel mostra isso porque e o que decide se da para responder.
routerAdd('POST', '/backend/v1/crm/instagram/sincronizar', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const conversas = body.conversas || []
  const igUserId = String(body.ig_user_id || '29130460376604011')

  let novasConv = 0
  let novasMsg = 0
  let atualizadas = 0

  const colConv = $app.findCollectionByNameOrId('instagram_conversas')
  const colMsg = $app.findCollectionByNameOrId('instagram_mensagens')

  for (let i = 0; i < conversas.length; i++) {
    const c = conversas[i]
    const threadId = String(c.thread_id || c.id || '')
    if (!threadId) continue

    // acha ou cria a conversa
    let conv = null
    try {
      conv = $app.findFirstRecordByFilter('instagram_conversas', 'thread_id = {:t}', {
        t: threadId,
      })
    } catch (_) {
      conv = null
    }
    const novo = !conv
    if (!conv) conv = new Record(colConv)

    const participante = c.participante || {}
    const msgs = c.mensagens || []
    const ultima = msgs.length ? msgs[0] : null
    const ultimaDeMim = ultima ? !!ultima.de_mim : false
    const ultimaEm = ultima ? String(ultima.em || '') : ''

    conv.set('thread_id', threadId)
    conv.set('ig_user_id', igUserId)
    if (participante.id) conv.set('participante_id', String(participante.id))
    if (participante.username) conv.set('participante_usuario', String(participante.username))
    if (participante.nome) conv.set('participante_nome', String(participante.nome))
    if (ultima) conv.set('ultima_mensagem', String(ultima.texto || '').slice(0, 2000))
    if (ultimaEm) conv.set('ultima_em', ultimaEm)
    conv.set('ultima_de_mim', ultimaDeMim)
    conv.set('qtd_mensagens', msgs.length)
    conv.set('precisa_resposta', !ultimaDeMim && msgs.length > 0)

    if (ultimaEm && !ultimaDeMim) {
      try {
        const t = new Date(ultimaEm).getTime()
        if (t > 0) conv.set('janela_aberta_ate', new Date(t + 24 * 3600 * 1000).toISOString())
      } catch (_) {}
    }

    const stAtual = conv.getString('status')
    if (!stAtual) conv.set('status', novo ? 'nova' : 'em_atendimento')

    try {
      $app.save(conv)
      if (novo) novasConv++
      else atualizadas++
    } catch (_) {
      continue
    }

    // grava as mensagens
    for (let j = 0; j < msgs.length; j++) {
      const m = msgs[j]
      const mid = String(m.id || '')
      if (!mid) continue
      let existe = null
      try {
        existe = $app.findFirstRecordByFilter('instagram_mensagens', 'msg_id = {:m}', { m: mid })
      } catch (_) {
        existe = null
      }
      if (existe) continue

      const rec = new Record(colMsg)
      rec.set('msg_id', mid)
      rec.set('conversa', conv.id)
      rec.set('direcao', m.de_mim ? 'enviada' : 'recebida')
      rec.set('texto', String(m.texto || '').slice(0, 4000))
      if (m.de_usuario) rec.set('de_usuario', String(m.de_usuario))
      if (m.para_usuario) rec.set('para_usuario', String(m.para_usuario))
      rec.set('tipo', String(m.tipo || 'texto'))
      if (m.em) rec.set('enviada_em', String(m.em))
      rec.set('lida', false)
      try {
        $app.save(rec)
        novasMsg++
      } catch (_) {}
    }
  }

  try {
    $app
      .logger()
      .info(
        'ig sync',
        'conv',
        String(novasConv),
        'atualizadas',
        String(atualizadas),
        'msg',
        String(novasMsg),
      )
  } catch (_) {}

  return e.json(200, {
    ok: true,
    conversas_novas: novasConv,
    conversas_atualizadas: atualizadas,
    mensagens_novas: novasMsg,
  })
})

routerAdd('GET', '/backend/v1/crm/instagram/painel', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const conversas = $app.findRecordsByFilter('instagram_conversas', '', '-ultima_em', 500, 0)
  const agora = Date.now()

  const precisam = []
  const aguardando = []
  let respondidas = 0
  let total = 0

  for (let i = 0; i < conversas.length; i++) {
    const c = conversas[i]
    if (c.getString('status') === 'arquivada') continue
    total++

    const ultima = c.getDateTime('ultima_em')
    const tsUltima = ultima && !ultima.isZero() ? ultima.time().unix() * 1000 : 0
    const horasDesde = tsUltima ? Math.round((agora - tsUltima) / 3600000) : null

    const item = {
      id: c.id,
      thread_id: c.getString('thread_id'),
      usuario: c.getString('participante_usuario'),
      nome: c.getString('participante_nome'),
      ultima_mensagem: String(c.getString('ultima_mensagem') || '').slice(0, 200),
      ultima_em: String(c.getString('ultima_em')).slice(0, 16),
      horas_desde: horasDesde,
      qtd: c.getInt('qtd_mensagens'),
      status: c.getString('status'),
      precisa_resposta: c.getBool('precisa_resposta'),
      ultima_de_mim: c.getBool('ultima_de_mim'),
      // a Meta só permite resposta livre dentro de 24h
      janela_aberta: horasDesde !== null && horasDesde < 24,
    }

    if (c.getBool('precisa_resposta')) {
      precisam.push(item)
    } else {
      if (item.ultima_de_mim) respondidas++
      aguardando.push(item)
    }
  }

  // ordena: mais recentes primeiro; e sinaliza quem está perto de vencer a janela
  precisam.sort(function (a, b) {
    return (a.horas_desde || 0) - (b.horas_desde || 0)
  })

  return e.json(200, {
    total_conversas: total,
    precisam_resposta: precisam.length,
    respondidas_por_mim: respondidas,
    proximas_de_vencer: precisam.filter(function (x) {
      return x.horas_desde !== null && x.horas_desde >= 18 && x.horas_desde < 24
    }).length,
    fora_da_janela: precisam.filter(function (x) {
      return !x.janela_aberta
    }).length,
    lista_precisam: precisam.slice(0, 40),
    lista_aguardando: aguardando.slice(0, 20),
    regra_meta:
      'Só é possível responder livremente até 24h após a última mensagem do cliente. Depois disso a Meta exige template pago.',
  })
})

routerAdd('GET', '/backend/v1/crm/instagram/conversas', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const limite = Math.min(100, Math.max(1, parseInt(q.limite, 10) || 30))
  const conversas = $app.findRecordsByFilter('instagram_conversas', '', '-ultima_em', limite, 0)

  const lista = []
  for (let i = 0; i < conversas.length; i++) {
    const c = conversas[i]
    const msgs = []
    try {
      const recs = $app.findRecordsByFilter(
        'instagram_mensagens',
        'conversa = {:c}',
        '-enviada_em',
        60,
        0,
        { c: c.id },
      )
      for (let j = 0; j < recs.length; j++) {
        msgs.push({
          id: recs[j].id,
          direcao: recs[j].getString('direcao'),
          texto: recs[j].getString('texto'),
          de: recs[j].getString('de_usuario'),
          tipo: recs[j].getString('tipo'),
          em: String(recs[j].getString('enviada_em')).slice(0, 16),
        })
      }
    } catch (_) {}

    lista.push({
      id: c.id,
      thread_id: c.getString('thread_id'),
      usuario: c.getString('participante_usuario'),
      nome: c.getString('participante_nome'),
      status: c.getString('status'),
      precisa_resposta: c.getBool('precisa_resposta'),
      mensagens: msgs,
    })
  }

  return e.json(200, { total: lista.length, lista: lista })
})

routerAdd('POST', '/backend/v1/crm/instagram/marcar', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const id = String(body.id || '')
  const status = String(body.status || '')
  if (!id) throw new BadRequestError('Informe a conversa.')
  if (['nova', 'em_atendimento', 'respondida', 'arquivada'].indexOf(status) < 0) {
    throw new BadRequestError('Status inválido.')
  }

  let conv = null
  try {
    conv = $app.findRecordById('instagram_conversas', id)
  } catch (_) {
    throw new NotFoundError('Conversa não encontrada.')
  }

  conv.set('status', status)
  if (status === 'respondida') {
    conv.set('precisa_resposta', false)
  }
  if (e.auth) conv.set('atendente', String(e.auth.getString('name') || e.auth.getString('email')))
  try {
    $app.save(conv)
  } catch (err) {
    throw new BadRequestError('Não foi possível atualizar: ' + String(err).slice(0, 100))
  }

  return e.json(200, { ok: true, id: id, status: status })
})
