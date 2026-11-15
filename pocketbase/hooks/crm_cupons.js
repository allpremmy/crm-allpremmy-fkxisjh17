// Cupom de recompra — regra aprovada pelo dono em 15/11/2026: 10% até R$ 30.
//
// O cupom é NOMINAL (um por cliente) e de uso único. Não é cupom de vitrine.
//
// Rotas:
//   GET  /crm/cupons/elegiveis  -> quem está no D+90 e deve receber cupom
//   POST /crm/cupons/emitir     -> gera o cupom de um cliente
//   POST /crm/cupons/validar    -> confere um código (valor, validade, uso)
//   POST /crm/cupons/aplicar    -> marca como usado no pedido
//   GET  /crm/cupons/resumo     -> quantos emitidos, usados, receita gerada
//
// TODAS exigem admin ou PROBE_KEY. O cupom nunca é criado em massa sem uma
// ação explícita.

// ---------------------------------------------------------------------------
routerAdd('GET', '/backend/v1/crm/cupons/elegiveis', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const DESCONTO_PCT = 10
  const DESCONTO_TETO = 30
  const VALIDADE_DIAS = 30

  const limite = Math.min(60, Math.max(1, parseInt(q.limite, 10) || 20))

  // quem ja tem cupom ativo nao recebe outro
  const jaTem = {}
  try {
    const cupons = $app.findRecordsByFilter('cupons', '', '-created', 20000, 0)
    for (let i = 0; i < cupons.length; i++) {
      const cid = cupons[i].getString('contact')
      const st = cupons[i].getString('status')
      if (cid && (st === 'ativo' || st === 'usado')) jaTem[cid] = true
    }
  } catch (_) {}

  const contatos = $app.findRecordsByFilter('contacts', '', '', 20000, 0)
  const lista = []

  for (let i = 0; i < contatos.length && lista.length < limite; i++) {
    const c = contatos[i]
    if (c.getString('tipo') === 'sistema') continue
    if (c.getString('rfm_segmento') === 'sem_compra') continue
    if (jaTem[c.id]) continue

    const qtd = c.getInt('qtd_compras') || 0
    if (qtd < 1) continue
    const dias = c.getInt('dias_sem_comprar') || 0
    // D+90: entre 85 e 180 dias sem comprar e ainda não é "perdido"
    if (dias < 85 || dias > 180) continue

    const fone = c.getString('phone') || c.getString('celular')
    const nome = String(c.getString('name') || '')
    const primeiro = nome.split(' ')[0] || 'tudo bem'
    const ticket = c.getFloat('ticket_medio') || 0
    // estimativa do desconto real: 10% do ticket, limitado ao teto
    const descontoEstimado = Math.min(Math.round(ticket * 0.1 * 100) / 100, DESCONTO_TETO)

    lista.push({
      contact_id: c.id,
      nome: nome,
      telefone: fone,
      qtd_compras: qtd,
      dias_sem_comprar: dias,
      ticket_medio: Math.round(ticket * 100) / 100,
      desconto_estimado: descontoEstimado,
      mensagem:
        'Oi ' +
        primeiro +
        '! Aqui é a AllPremmy. Faz ' +
        dias +
        ' dias da sua última compra e ' +
        'chegou coleção nova. Separei um cupom de 10% para você usar quando quiser — é só me ' +
        'dizer que eu te passo o código. Vale 30 dias.',
    })
  }

  return e.json(200, {
    regra: {
      desconto_pct: DESCONTO_PCT,
      desconto_teto: DESCONTO_TETO,
      validade_dias: VALIDADE_DIAS,
      criterio: 'Cliente com ao menos 1 compra e entre 85 e 180 dias sem comprar (D+90)',
    },
    elegiveis: lista.length,
    lista: lista,
  })
})

// ---------------------------------------------------------------------------
routerAdd('POST', '/backend/v1/crm/cupons/emitir', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const DESCONTO_PCT = 10
  const DESCONTO_TETO = 30
  const VALIDADE_DIAS = 30

  const body = e.requestInfo().body || {}
  const contactId = String(body.contact_id || '')
  if (!contactId) throw new BadRequestError('Informe o contato.')

  let contato = null
  try {
    contato = $app.findRecordById('contacts', contactId)
  } catch (_) {
    throw new BadRequestError('Contato não encontrado.')
  }

  // já tem cupom ativo?
  try {
    const ativos = $app.findRecordsByFilter('cupons', '', '-created', 500, 0)
    for (let i = 0; i < ativos.length; i++) {
      if (
        ativos[i].getString('contact') === contactId &&
        ativos[i].getString('status') === 'ativo'
      ) {
        return e.json(200, {
          ok: true,
          ja_existia: true,
          codigo: ativos[i].getString('codigo'),
          expira_em: ativos[i].getString('expira_em'),
        })
      }
    }
  } catch (_) {}

  // código legível: REC + 6 caracteres
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let codigo = ''
  for (let i = 0; i < 6; i++) {
    codigo += alfabeto.charAt(Math.floor(Math.random() * alfabeto.length))
  }
  codigo = 'REC' + codigo

  const agora = new Date()
  const expira = new Date(agora.getTime() + VALIDADE_DIAS * 86400000)

  const col = $app.findCollectionByNameOrId('cupons')
  const rec = new Record(col)
  rec.set('codigo', codigo)
  rec.set('contact', contactId)
  rec.set('regra', String(body.regra || 'recompra_90d'))
  rec.set('desconto_pct', DESCONTO_PCT)
  rec.set('desconto_teto', DESCONTO_TETO)
  rec.set('valor_minimo', 0)
  rec.set('status', 'ativo')
  rec.set('emitido_em', agora.toISOString())
  rec.set('expira_em', expira.toISOString())
  $app.save(rec)

  const primeiro = String(contato.getString('name') || '').split(' ')[0] || 'tudo bem'
  return e.json(200, {
    ok: true,
    ja_existia: false,
    codigo: codigo,
    desconto_pct: DESCONTO_PCT,
    desconto_teto: DESCONTO_TETO,
    expira_em: expira.toISOString().slice(0, 10),
    mensagem:
      'Oi ' +
      primeiro +
      '! Seu cupom da AllPremmy: ' +
      codigo +
      '. ' +
      '10% de desconto, até R$ 30, válido até ' +
      expira.toISOString().slice(0, 10) +
      '. É só me passar o código quando fechar o pedido.',
  })
})

// ---------------------------------------------------------------------------
routerAdd('POST', '/backend/v1/crm/cupons/validar', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const codigo = String(body.codigo || '')
    .trim()
    .toUpperCase()
  const valorPedido = Number(body.valor_pedido) || 0
  if (!codigo) throw new BadRequestError('Informe o código do cupom.')

  let cupom = null
  try {
    cupom = $app.findFirstRecordByFilter('cupons', 'codigo = {:c}', { c: codigo })
  } catch (_) {
    cupom = null
  }
  if (!cupom) {
    return e.json(200, {
      valido: false,
      motivo: 'Cupom não encontrado.',
      desconto: 0,
    })
  }

  const st = cupom.getString('status')
  if (st === 'usado') {
    return e.json(200, { valido: false, motivo: 'Cupom já utilizado.', desconto: 0 })
  }
  if (st === 'cancelado') {
    return e.json(200, { valido: false, motivo: 'Cupom cancelado.', desconto: 0 })
  }

  const exp = cupom.getDateTime('expira_em')
  if (exp && !exp.isZero() && exp.time().unix() * 1000 < Date.now()) {
    return e.json(200, { valido: false, motivo: 'Cupom vencido.', desconto: 0 })
  }

  const pct = cupom.getFloat('desconto_pct') || DESCONTO_PCT
  const teto = cupom.getFloat('desconto_teto') || DESCONTO_TETO
  const minimo = cupom.getFloat('valor_minimo') || 0

  if (valorPedido > 0 && valorPedido < minimo) {
    return e.json(200, {
      valido: false,
      motivo: 'Pedido abaixo do mínimo de R$ ' + minimo.toFixed(2) + '.',
      desconto: 0,
    })
  }

  const calculado = valorPedido > 0 ? Math.round(valorPedido * pct) / 100 : 0
  const desconto = valorPedido > 0 ? Math.min(calculado, teto) : null

  return e.json(200, {
    valido: true,
    codigo: codigo,
    desconto_pct: pct,
    desconto_teto: teto,
    valor_pedido: valorPedido,
    desconto: desconto,
    desconto_limitado_pelo_teto: valorPedido > 0 ? calculado > teto : false,
    contact_id: cupom.getString('contact'),
    expira_em: String(cupom.getString('expira_em')).slice(0, 10),
  })
})

// ---------------------------------------------------------------------------
routerAdd('POST', '/backend/v1/crm/cupons/aplicar', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const codigo = String(body.codigo || '')
    .trim()
    .toUpperCase()
  const orderId = String(body.order_id || '')
  const valorPedido = Number(body.valor_pedido) || 0
  if (!codigo || !orderId) throw new BadRequestError('Informe código e pedido.')

  let cupom = null
  try {
    cupom = $app.findFirstRecordByFilter('cupons', 'codigo = {:c}', { c: codigo })
  } catch (_) {
    cupom = null
  }
  if (!cupom) throw new BadRequestError('Cupom não encontrado.')
  if (cupom.getString('status') !== 'ativo') throw new BadRequestError('Cupom não está ativo.')

  const pct = cupom.getFloat('desconto_pct') || DESCONTO_PCT
  const teto = cupom.getFloat('desconto_teto') || DESCONTO_TETO
  const calculado = Math.round(valorPedido * pct) / 100
  const desconto = Math.min(calculado, teto)

  cupom.set('status', 'usado')
  cupom.set('usado_em', new DateTime().string())
  cupom.set('order', orderId)
  cupom.set('valor_desconto_aplicado', desconto)
  $app.save(cupom)

  // grava o cupom no pedido também
  try {
    const o = $app.findRecordById('orders', orderId)
    o.set('cupom_codigo', codigo)
    o.set('cupom_desconto', desconto)
    $app.save(o)
  } catch (_) {}

  return e.json(200, {
    ok: true,
    codigo: codigo,
    desconto_aplicado: desconto,
    desconto_limitado_pelo_teto: calculado > teto,
  })
})

// ---------------------------------------------------------------------------
routerAdd('GET', '/backend/v1/crm/cupons/resumo', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const DESCONTO_PCT = 10
  const DESCONTO_TETO = 30
  const VALIDADE_DIAS = 30

  const cupons = $app.findRecordsByFilter('cupons', '', '-created', 20000, 0)

  // ---- lista dos cupons emitidos, com nome do cliente ----
  const lista = []

  let emitidos = 0
  let usados = 0
  let ativos = 0
  let vencidos = 0
  let descontoTotal = 0

  for (let i = 0; i < cupons.length; i++) {
    const c = cupons[i]
    emitidos++
    const st = c.getString('status')
    if (st === 'usado') {
      usados++
      descontoTotal += c.getFloat('valor_desconto_aplicado') || 0
    } else if (st === 'ativo') {
      const exp = c.getDateTime('expira_em')
      if (exp && !exp.isZero() && exp.time().unix() * 1000 < Date.now()) vencidos++
      else ativos++
    }

    if (lista.length < 100) {
      let nome = ''
      try {
        const cid = c.getString('contact')
        if (cid) nome = $app.findRecordById('contacts', cid).getString('name')
      } catch (_) {}
      const exp2 = c.getDateTime('expira_em')
      const vencidoPorData = exp2 && !exp2.isZero() && exp2.time().unix() * 1000 < Date.now()
      let stMostrar = st
      if (stMostrar === 'ativo' && vencidoPorData) stMostrar = 'expirado'
      lista.push({
        id: c.id,
        codigo: c.getString('codigo'),
        cliente: nome,
        regra: c.getString('regra'),
        status: stMostrar,
        desconto_pct: c.getFloat('desconto_pct'),
        desconto_teto: c.getFloat('desconto_teto'),
        emitido_em: String(c.getString('emitido_em')).slice(0, 10),
        expira_em: String(c.getString('expira_em')).slice(0, 10),
        usado_em: String(c.getString('usado_em')).slice(0, 10),
        valor_desconto_aplicado: c.getFloat('valor_desconto_aplicado') || 0,
      })
    }
  }

  return e.json(200, {
    regra: {
      desconto_pct: DESCONTO_PCT,
      desconto_teto: DESCONTO_TETO,
      validade_dias: VALIDADE_DIAS,
    },
    emitidos: emitidos,
    usados: usados,
    ativos: ativos,
    vencidos: vencidos,
    taxa_uso_pct: emitidos > 0 ? Math.round((usados / emitidos) * 1000) / 10 : 0,
    desconto_total_concedido: Math.round(descontoTotal * 100) / 100,
    lista: lista,
  })
})
