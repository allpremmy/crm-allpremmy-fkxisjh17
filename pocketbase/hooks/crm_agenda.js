// Agenda do vendedor — missao item 3, padrao Dito CRM.
//
// A regra que importa: a lista e CURTA e cada nome tem um MOTIVO e uma MENSAGEM.
// Lista de 3.546 contatos nao e agenda, e lista de telefone. O vendedor precisa
// de 10 a 15 nomes por dia, com o porque ao lado.
//
// Como a lista e montada (por prioridade, nao por ordem alfabetica):
//   1. Campeao/fiel com recompra vencida — ja comprou, ja confia, so precisa ser lembrado
//   2. Comprou 1x e nunca voltou ha mais de 30 dias — o maior grupo da base
//   3. Potencial revendedor (comprou e gastou acima do ticket medio)
//   4. Hibernando — comprou, sumiu, ainda da tempo
//   5. Prospect com etiqueta de cliente — nunca comprou, mas se identificou
//
// O que fica de fora, de proposito:
//   - contato sem telefone (nao da para ligar nem mandar mensagem)
//   - contato contatado nos ultimos N dias (nao incomodar duas vezes)
//
// Rotas:
//   GET  /backend/v1/crm/agenda          -> lista do dia, com motivo e mensagem
//   POST /backend/v1/crm/agenda/contatei -> marca que o vendedor falou
//   GET  /backend/v1/crm/agenda/desempenho -> receita influenciada

// ---------------------------------------------------------------------------
// GET /backend/v1/crm/agenda
// ---------------------------------------------------------------------------
routerAdd('GET', '/backend/v1/crm/agenda', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const limite = Math.min(40, Math.max(1, parseInt(q.limite, 10) || 12))

  const hoje = new Date()
  const hojeIso = hoje.toISOString().slice(0, 10)

  // quem ja foi contatado nos ultimos 7 dias nao volta na lista
  const contatadosRecentes = {}
  try {
    const acts = $app.findRecordsByFilter('activities', '', '-created', 3000, 0)
    const corte = new Date(hoje.getTime() - 7 * 86400000)
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i]
      const cid = a.getString('contact')
      if (!cid) continue
      const criado = a.getDateTime('created')
      if (criado && !criado.isZero() && criado.time().unix() * 1000 >= corte.getTime()) {
        contatadosRecentes[cid] = true
      }
    }
  } catch (_) {}

  const contatos = $app.findRecordsByFilter('contacts', '', '', 12000, 0)

  // ticket medio geral, para classificar "gastou acima da media"
  let somaTotal = 0
  let qtdCompradores = 0
  for (let i = 0; i < contatos.length; i++) {
    const t = contatos[i].getFloat('total_gasto') || 0
    if (t > 0) {
      somaTotal += t
      qtdCompradores++
    }
  }
  const ticketMedio = qtdCompradores ? somaTotal / qtdCompradores : 0

  const candidatos = []
  const descartados = { sem_telefone: 0, contatado_recente: 0, sem_motivo: 0, interno: 0 }

  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    const fone = c.getString('phone') || c.getString('celular')
    if (!fone) {
      descartados.sem_telefone++
      continue
    }
    if (contatadosRecentes[c.id]) {
      descartados.contatado_recente++
      continue
    }

    const nome = String(c.getString('name') || '').trim()
    const nomeL = nome.toLowerCase()

    // ---- FILTRO DE CONTATO INTERNO ----
    // A agenda trouxe "Allyson Siqueira AllPremmy", "Allpremmy Estoque" e
    // "Cliente" generico (nome sem sobrenome). Vendedor ligando para o proprio
    // dono e para o estoque e tempo perdido, e mancha a metrica.
    const soMarcaOuVazio =
      nomeL.replace(/allpremmy|all premmy/g, '').trim().length === 0 ||
      nomeL
        .replace(/allpremmy|all premmy/g, '')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length < 2
    if (
      nomeL === 'cliente' ||
      nomeL.indexOf('estoque') >= 0 ||
      nomeL.indexOf('fornecedor') >= 0 ||
      nomeL.indexOf('representa') >= 0 ||
      (nomeL.indexOf('allyson') >= 0 && nomeL.indexOf('siqueira') >= 0) ||
      (nomeL.indexOf('allpremmy') >= 0 && soMarcaOuVazio)
    ) {
      descartados.interno = (descartados.interno || 0) + 1
      continue
    }

    const qtd = c.getInt('qtd_compras') || 0
    const total = c.getFloat('total_gasto') || 0
    const dias = c.getInt('dias_sem_comprar') || 0
    const seg = c.getString('rfm_segmento') || ''
    const etiquetas = String(c.getString('whatsapp_labels') || '').toLowerCase()

    let prioridade = 0
    let motivo = ''
    let segmentoMsg = ''
    let potencial = 0

    // ---- 1. campeao / fiel com recompra vencida ----
    if ((seg === 'campeao' || seg === 'fiel') && dias > 45) {
      prioridade = 100 + Math.min(30, dias / 10)
      motivo = 'Cliente ' + seg + ' sem comprar há ' + dias + ' dias'
      segmentoMsg = 'recompra_vencida'
      potencial = Math.round(total * 0.3 * 100) / 100
    }
    // ---- 2. comprou 1x e nunca voltou ----
    else if (qtd === 1 && dias > 30) {
      prioridade = 80 + Math.min(25, dias / 12)
      motivo = 'Comprou uma vez há ' + dias + ' dias e não voltou'
      segmentoMsg = 'primeira_compra'
      potencial = Math.round((total || ticketMedio) * 0.4 * 100) / 100
    }
    // ---- 3. potencial revendedor ----
    else if (qtd >= 2 && total > ticketMedio * 1.5) {
      prioridade = 75
      motivo = 'Comprou ' + qtd + 'x e gastou R$ ' + total.toFixed(2) + ' — perfil de revenda'
      segmentoMsg = 'revendedor'
      potencial = Math.round(total * 0.25 * 100) / 100
    }
    // ---- 4. hibernando ----
    else if (seg === 'hibernando') {
      prioridade = 60
      motivo = 'Cliente em hibernação (' + dias + ' dias sem comprar)'
      segmentoMsg = 'hibernando'
      potencial = Math.round((total || ticketMedio) * 0.2 * 100) / 100
    }
    // ---- 5. prospect: NUNCA comprou, mas o sinal esta no NOME ----
    // Ao testar com a base real (3.685 contatos), a agenda devolveu so 2 nomes:
    // os contatos do WhatsApp nao trazem etiqueta, mas o dono os nomeia como
    // "Cliente Fulano" ou "Fulano Allpremmy". Olhar apenas a etiqueta descartava
    // 3.544 pessoas. O nome e o sinal mais confiavel nesta base.
    else if (
      qtd === 0 &&
      (nomeL.indexOf('cliente') >= 0 ||
        nomeL.indexOf('allpremmy') >= 0 ||
        nomeL.indexOf('all premmy') >= 0 ||
        etiquetas.indexOf('cliente') >= 0 ||
        etiquetas.indexOf('allpremmy') >= 0)
    ) {
      prioridade = 40
      motivo = 'Cliente na agenda do WhatsApp, ainda sem compra registrada'
      segmentoMsg = 'prospect'
      potencial = Math.round(ticketMedio * 0.5 * 100) / 100
    }

    if (!prioridade) {
      descartados.sem_motivo++
      continue
    }

    // mensagem pronta por segmento
    const primeiroNome = nome.split(' ')[0] || 'tudo bem'
    let mensagem = ''
    if (segmentoMsg === 'recompra_vencida') {
      mensagem =
        'Oi ' +
        primeiroNome +
        '! Aqui é da AllPremmy. Faz ' +
        dias +
        ' dias da sua última compra e chegaram peças novas. Quer que eu te mande fotos do que chegou?'
    } else if (segmentoMsg === 'primeira_compra') {
      mensagem =
        'Oi ' +
        primeiroNome +
        '! Aqui é da AllPremmy. Vi que você comprou com a gente em ' +
        (dias > 60 ? 'faz um tempo' : 'recentemente') +
        ' e queria saber se ficou tudo certo com a peça. Tem novidade na loja essa semana — te mando as fotos?'
    } else if (segmentoMsg === 'revendedor') {
      mensagem =
        'Oi ' +
        primeiroNome +
        '! Aqui é da AllPremmy. Você já comprou ' +
        qtd +
        ' vezes com a gente e temos condição especial para revenda (a partir de 10 peças). Quer que eu te passe a tabela?'
    } else if (segmentoMsg === 'hibernando') {
      mensagem =
        'Oi ' +
        primeiroNome +
        '! Aqui é da AllPremmy. Faz ' +
        dias +
        ' dias que você não aparece por aqui. Temos peças novas e uma condição especial no Pix. Quer ver?'
    } else {
      mensagem =
        'Oi ' +
        primeiroNome +
        '! Aqui é da AllPremmy, moda masculina e perfumaria em Caucaia. Posso te mostrar as novidades da semana?'
    }

    candidatos.push({
      prioridade: Math.round(prioridade * 10) / 10,
      id: c.id,
      nome: nome,
      telefone: fone,
      cidade: c.getString('city') || '',
      pedidos: qtd,
      total_gasto: Math.round(total * 100) / 100,
      dias_sem_comprar: dias,
      ultima_compra: String(c.getString('ultima_compra') || '').slice(0, 10),
      segmento: seg,
      motivo: motivo,
      mensagem: mensagem,
      potencial: potencial,
      etiquetas: String(c.getString('whatsapp_labels') || '').slice(0, 80),
    })
  }

  candidatos.sort(function (a, b) {
    return b.prioridade - a.prioridade
  })
  const lista = candidatos.slice(0, limite)

  let potencialTotal = 0
  for (let i = 0; i < lista.length; i++) potencialTotal += lista[i].potencial

  // quantos ja foram marcados como contatados hoje
  let contatadosHoje = 0
  try {
    const acts = $app.findRecordsByFilter('activities', '', '-created', 3000, 0)
    for (let i = 0; i < acts.length; i++) {
      const criado = acts[i].getDateTime('created')
      if (
        criado &&
        !criado.isZero() &&
        String(criado.time().toISOString()).slice(0, 10) === hojeIso
      ) {
        contatadosHoje++
      }
    }
  } catch (_) {}

  return e.json(200, {
    data: hojeIso,
    limite: limite,
    total_candidatos: candidatos.length,
    lista: lista,
    resumo: {
      contatados_hoje: contatadosHoje,
      potencial_total_lista: Math.round(potencialTotal * 100) / 100,
      ticket_medio_base: Math.round(ticketMedio * 100) / 100,
      descartados: descartados,
    },
  })
})

// ---------------------------------------------------------------------------
// POST /backend/v1/crm/agenda/contatei
// ---------------------------------------------------------------------------
routerAdd('POST', '/backend/v1/crm/agenda/contatei', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const contactId = String(body.contact_id || '')
  if (!contactId) throw new BadRequestError('Informe o contato.')
  const canal =
    ['whatsapp', 'ligacao', 'email', 'visita'].indexOf(String(body.canal)) >= 0
      ? String(body.canal)
      : 'whatsapp'

  let contato = null
  try {
    contato = $app.findRecordById('contacts', contactId)
  } catch (_) {
    throw new BadRequestError('Contato nao encontrado.')
  }

  const col = $app.findCollectionByNameOrId('activities')
  const rec = new Record(col)
  rec.set('title', 'Agenda: ' + String(body.motivo || 'contato').slice(0, 100))
  rec.set('kind', canal)
  rec.set('contact', contactId)
  rec.set('done', true)
  rec.set('due', new DateTime().string())
  rec.set(
    'notes',
    String(body.observacao || 'Marcado como contatado na agenda do vendedor.').slice(0, 4000),
  )
  if (e.auth) rec.set('owner', e.auth.id)
  $app.save(rec)

  return e.json(200, {
    ok: true,
    activity_id: rec.id,
    contato: contato.getString('name'),
    quando: new DateTime().string(),
  })
})

// ---------------------------------------------------------------------------
// GET /backend/v1/crm/agenda/desempenho — receita influenciada
// ---------------------------------------------------------------------------
routerAdd('GET', '/backend/v1/crm/agenda/desempenho', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const dias = Math.max(7, Math.min(180, parseInt(q.dias, 10) || 30))
  const corte = new Date(Date.now() - dias * 86400000)

  // contatos que foram contatados no periodo, com a data do contato
  const contatoEm = {}
  let totalContatados = 0
  try {
    const acts = $app.findRecordsByFilter('activities', '', '-created', 5000, 0)
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i]
      const cid = a.getString('contact')
      if (!cid) continue
      const criado = a.getDateTime('created')
      if (!criado || criado.isZero()) continue
      const ts = criado.time().unix() * 1000
      if (ts < corte.getTime()) continue
      if (!contatoEm[cid] || ts < contatoEm[cid]) contatoEm[cid] = ts
      totalContatados++
    }
  } catch (_) {}

  // pedidos desses contatos DEPOIS do contato, ate 30 dias depois
  let receitaInfluenciada = 0
  let pedidosInfluenciados = 0
  const clientesQueCompraram = {}
  try {
    const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 10000, 0)
    for (let i = 0; i < pedidos.length; i++) {
      const o = pedidos[i]
      if (o.getString('status') === 'cancelado') continue
      const cid = o.getString('contact')
      if (!cid || !contatoEm[cid]) continue
      const dt = String(o.getString('placed_at') || '').slice(0, 10)
      if (!dt) continue
      const tsPedido = new Date(dt + 'T00:00:00').getTime()
      const janela = 30 * 86400000
      if (tsPedido >= contatoEm[cid] && tsPedido <= contatoEm[cid] + janela) {
        receitaInfluenciada += o.getFloat('total') || 0
        pedidosInfluenciados++
        clientesQueCompraram[cid] = true
      }
    }
  } catch (_) {}

  const qtdContatosUnicos = Object.keys(contatoEm).length
  const qtdQueCompraram = Object.keys(clientesQueCompraram).length

  return e.json(200, {
    periodo_dias: dias,
    contatos_registrados: totalContatados,
    contatos_unicos: qtdContatosUnicos,
    clientes_que_compraram: qtdQueCompraram,
    taxa_conversao_pct: qtdContatosUnicos
      ? Math.round((qtdQueCompraram / qtdContatosUnicos) * 1000) / 10
      : 0,
    receita_influenciada: Math.round(receitaInfluenciada * 100) / 100,
    pedidos_influenciados: pedidosInfluenciados,
    observacao:
      'Receita influenciada = pedidos do cliente em ate 30 dias após o contato registrado. Não prova causa, indica correlação — e é a métrica que o vendedor consegue mover.',
  })
})
