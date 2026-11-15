// Pos-venda + NPS — missao item 5.
//
// Regras (padrao Dito CRM):
//   - pesquisa sai 3 dias apos a entrega: tempo de usar o produto, nao de
//     receber a caixa
//   - nota 0-6 = DETRATOR -> cria tarefa para o DONO no mesmo dia, com prazo
//     de 24h. Detrator sem resposta vira avaliacao 1 estrela no Google.
//   - nota 7-8 = NEUTRO -> entra em follow-up
//   - nota 9-10 = PROMOTOR -> pede avaliacao no Google (onde vira prova social)
//
// Rotas:
//   GET  /crm/nps/pendentes   -> quem ja pode receber a pesquisa (entregue ha 3+ dias)
//   POST /crm/nps/enviar      -> marca como enviado e devolve a mensagem pronta
//   POST /crm/nps/responder   -> grava a nota, classifica e abre tarefa se detrator
//   GET  /crm/nps/resumo      -> NPS do periodo, distribuicao, detratores abertos

// ---------------------------------------------------------------------------
// GET /crm/nps/pendentes
// ---------------------------------------------------------------------------
routerAdd('GET', '/backend/v1/crm/nps/pendentes', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const diasEspera = Math.max(1, parseInt(q.dias, 10) || 3)
  const limite = Math.min(50, Math.max(1, parseInt(q.limite, 10) || 15))
  const corte = new Date(Date.now() - diasEspera * 86400000)

  // quem ja recebeu pesquisa nao recebe de novo
  const jaPesquisado = {}
  try {
    const nps = $app.findRecordsByFilter('nps_surveys', '', '-created', 20000, 0)
    for (let i = 0; i < nps.length; i++) {
      const oid = nps[i].getString('order')
      if (oid) jaPesquisado[oid] = true
    }
  } catch (_) {}

  const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 20000, 0)
  const contatoCache = {}
  const lista = []

  for (let i = 0; i < pedidos.length && lista.length < limite; i++) {
    const o = pedidos[i]
    if (o.getString('status') !== 'entregue') continue
    if (jaPesquisado[o.id]) continue
    const dt = String(o.getString('placed_at') || '').slice(0, 10)
    if (!dt) continue
    const ts = new Date(dt + 'T00:00:00').getTime()
    if (ts > corte.getTime()) continue

    const cid = o.getString('contact')
    if (!cid) continue
    if (!(cid in contatoCache)) {
      try {
        contatoCache[cid] = $app.findRecordById('contacts', cid)
      } catch (_) {
        contatoCache[cid] = null
      }
    }
    const c = contatoCache[cid]
    if (!c) continue
    const fone = c.getString('phone') || c.getString('celular')
    if (!fone) continue

    const nome = String(c.getString('name') || '')
    const primeiro = nome.split(' ')[0] || 'tudo bem'
    lista.push({
      order_id: o.id,
      contact_id: c.id,
      numero_pedido: o.getString('numero_tiny'),
      nome: nome,
      telefone: fone,
      dias_desde_compra: Math.round((Date.now() - ts) / 86400000),
      mensagem:
        'Oi ' +
        primeiro +
        '! Aqui é a AllPremmy. De 0 a 10, qual a chance de você indicar ' +
        'a gente para um amigo? Sua resposta ajuda muito — e se tiver qualquer problema com ' +
        'a peça, me conta aqui que eu resolvo.',
    })
  }

  return e.json(200, {
    dias_espera: diasEspera,
    pendentes: lista.length,
    lista: lista,
    observacao:
      'Só entra pedido ENTREGUE, com mais de ' +
      diasEspera +
      ' dias, com telefone e que ainda não recebeu pesquisa.',
  })
})

// ---------------------------------------------------------------------------
// POST /crm/nps/enviar  { order_id, contact_id, canal }
// ---------------------------------------------------------------------------
routerAdd('POST', '/backend/v1/crm/nps/enviar', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const orderId = String(body.order_id || '')
  const contactId = String(body.contact_id || '')
  if (!orderId || !contactId) throw new BadRequestError('Informe pedido e contato.')

  const col = $app.findCollectionByNameOrId('nps_surveys')
  const rec = new Record(col)
  rec.set('contact', contactId)
  rec.set('order', orderId)
  rec.set('tipo', 'nps')
  rec.set('status', 'enviado')
  rec.set('enviado_em', new DateTime().string())
  rec.set('canal', String(body.canal || 'whatsapp').slice(0, 40))
  $app.save(rec)

  return e.json(200, { ok: true, id: rec.id })
})

// ---------------------------------------------------------------------------
// POST /crm/nps/responder  { id, nota, comentario }
// ---------------------------------------------------------------------------
routerAdd('POST', '/backend/v1/crm/nps/responder', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const id = String(body.id || '')
  const nota = parseInt(body.nota, 10)
  if (!id) throw new BadRequestError('Informe a pesquisa.')
  if (isNaN(nota) || nota < 0 || nota > 10) throw new BadRequestError('Nota de 0 a 10.')

  let rec = null
  try {
    rec = $app.findRecordById('nps_surveys', id)
  } catch (_) {
    throw new BadRequestError('Pesquisa não encontrada.')
  }

  let classificacao = 'neutro'
  if (nota <= 6) classificacao = 'detrator'
  else if (nota >= 9) classificacao = 'promotor'

  rec.set('nota', nota)
  rec.set('classificacao', classificacao)
  rec.set('status', 'respondido')
  rec.set('respondido_em', new DateTime().string())
  if (body.comentario) rec.set('comentario', String(body.comentario).slice(0, 2000))
  if (body.respondido_por) rec.set('respondido_por', String(body.respondido_por).slice(0, 120))

  // ---- DETRATOR: cria tarefa para o dono no mesmo dia ----
  let tarefaId = ''
  if (classificacao === 'detrator') {
    try {
      const colAct = $app.findCollectionByNameOrId('activities')
      const act = new Record(colAct)
      const contactId = rec.getString('contact')
      act.set('title', 'DETRATOR: ligar hoje — nota ' + nota + '/10')
      act.set('kind', 'ligacao')
      if (contactId) act.set('contact', contactId)
      act.set('done', false)
      // prazo: hoje mesmo
      act.set('due', new DateTime().string())
      act.set(
        'notes',
        (
          'Cliente deu nota ' +
          nota +
          '/10. ' +
          (body.comentario
            ? 'Comentário: ' + String(body.comentario).slice(0, 500)
            : 'Sem comentário.') +
          ' Ligar em até 24h: detrator sem resposta vira avaliação 1 estrela no Google.'
        ).slice(0, 4000),
      )
      $app.save(act)
      tarefaId = act.id
      rec.set('tarefa_criada', true)
    } catch (err) {
      $app.logger().warn('nps tarefa detrator', 'err', String(err).slice(0, 120))
    }
  }

  $app.save(rec)

  // ---- atualiza o contato ----
  try {
    const c = $app.findRecordById('contacts', rec.getString('contact'))
    c.set('nps_ultimo', nota)
    c.set('nps_classificacao', classificacao)
    c.set('nps_respondido_em', new DateTime().string())
    c.set('nps_pesquisas', (c.getInt('nps_pesquisas') || 0) + 1)
    $app.save(c)
  } catch (_) {}

  // ---- resposta pronta, por classificacao ----
  let resposta = ''
  if (classificacao === 'detrator') {
    resposta =
      'Obrigado pela sinceridade — e desculpa não ter sido como você esperava. ' +
      'Já passei seu caso para o responsável da loja, que vai falar com você hoje mesmo. ' +
      'A gente prefere resolver do que perder você.'
  } else if (classificacao === 'neutro') {
    resposta =
      'Obrigado pela resposta! Se puder me dizer o que faltou para ser nota 10, ' +
      'eu levo direto para o dono da loja. É assim que a gente melhora.'
  } else {
    resposta =
      'Que bom saber! Se você puder deixar essa avaliação no Google, ajuda muito a loja ' +
      'a ser encontrada por mais gente: [LINK DE AVALIAÇÃO]. Obrigado de verdade.'
  }

  return e.json(200, {
    ok: true,
    nota: nota,
    classificacao: classificacao,
    tarefa_dono_criada: !!tarefaId,
    tarefa_id: tarefaId,
    resposta_sugerida: resposta,
    observacao:
      classificacao === 'detrator'
        ? 'Tarefa criada para o dono com prazo de hoje. Ligar em até 24h.'
        : '',
  })
})

// ---------------------------------------------------------------------------
// GET /crm/nps/resumo
// ---------------------------------------------------------------------------
routerAdd('GET', '/backend/v1/crm/nps/resumo', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const dias = Math.max(7, Math.min(365, parseInt(q.dias, 10) || 90))
  const corte = new Date(Date.now() - dias * 86400000)

  let pesquisas = []
  try {
    pesquisas = $app.findRecordsByFilter('nps_surveys', '', '-created', 20000, 0)
  } catch (_) {
    pesquisas = []
  }

  let enviadas = 0
  let respondidas = 0
  let detratores = 0
  let neutros = 0
  let promotores = 0
  let soma = 0
  let detratoresSemTarefa = 0
  const comentarios = []
  const porMes = {}

  for (let i = 0; i < pesquisas.length; i++) {
    const p = pesquisas[i]
    const criado = p.getDateTime('created')
    const ts = criado && !criado.isZero() ? criado.time().unix() * 1000 : 0
    if (ts && ts < corte.getTime()) continue

    enviadas++
    if (p.getString('status') !== 'respondido') continue
    respondidas++

    const nota = p.getInt('nota')
    const cls = p.getString('classificacao')
    soma += nota
    if (cls === 'detrator') {
      detratores++
      if (!p.getBool('tarefa_criada')) detratoresSemTarefa++
      comentarios.push({
        nota: nota,
        comentario: String(p.getString('comentario') || '').slice(0, 200),
        quando: String(p.getString('respondido_em') || '').slice(0, 10),
      })
    } else if (cls === 'promotor') promotores++
    else neutros++

    const mes = String(p.getString('respondido_em') || '').slice(0, 7)
    if (mes) {
      if (!porMes[mes]) porMes[mes] = { n: 0, soma: 0, detratores: 0 }
      porMes[mes].n++
      porMes[mes].soma += nota
      if (cls === 'detrator') porMes[mes].detratores++
    }
  }

  // NPS = %promotores - %detratores (de -100 a +100)
  const nps = respondidas > 0 ? Math.round(((promotores - detratores) / respondidas) * 100) : null
  const media = respondidas > 0 ? Math.round((soma / respondidas) * 10) / 10 : null
  const taxaResposta = enviadas > 0 ? Math.round((respondidas / enviadas) * 1000) / 10 : 0

  const meses = {}
  for (const m in porMes) {
    meses[m] = {
      nps:
        porMes[m].n > 0
          ? Math.round(((porMes[m].n - porMes[m].detratores * 2) / porMes[m].n) * 100)
          : null,
      respondidas: porMes[m].n,
      media: Math.round((porMes[m].soma / porMes[m].n) * 10) / 10,
    }
  }

  return e.json(200, {
    periodo_dias: dias,
    enviadas: enviadas,
    respondidas: respondidas,
    taxa_resposta_pct: taxaResposta,
    nps: nps,
    nota_media: media,
    distribuicao: { detratores: detratores, neutros: neutros, promotores: promotores },
    detratores_sem_tarefa: detratoresSemTarefa,
    comentarios_detratores: comentarios.slice(0, 10),
    por_mes: meses,
    observacao:
      respondidas === 0
        ? 'Nenhuma pesquisa respondida ainda. Envie a primeira pela lista de pendentes.'
        : 'NPS acima de 50 é excelente em varejo. Abaixo de 0 exige ação imediata no atendimento.',
  })
})
