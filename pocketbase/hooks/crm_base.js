// GET /backend/v1/crm/base — painel da base de clientes.
// O que o dono pediu em 14/11/2026: "quero o CRM 100% completo e com painel
// para eu conseguir visualizar". Este endpoint entrega os números da BASE
// (não do funil de vendas, que já existe no Painel): quantos contatos existem,
// como estão classificados, quantos têm nome, quantos compraram, e o que falta
// para cada grupo virar cliente de verdade.
//
// Regra: nada de número inventado. Tudo sai de contacts/orders do banco.
routerAdd('GET', '/backend/v1/crm/base', (e) => {
  if (!e.auth) throw new ForbiddenError('Faça login.')
  const role = e.auth.getString('role')
  if (role !== 'admin') throw new ForbiddenError('Somente administrador.')

  const contatos = $app.findRecordsByFilter('contacts', '', '', 5000, 0)
  const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 5000, 0)

  // ids que são registro genérico do ERP (balcão), não pessoa
  const sistema = {}
  const porTipo = { cliente: 0, fornecedor: 0, sem_nome: 0, indefinido: 0, sistema: 0 }
  const porSegmento = {}
  let semNome = 0
  let semTelefone = 0
  let comTelefone = 0
  let pausados = 0
  let comEmail = 0
  let comDoc = 0
  let comprouPerfume = 0

  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    const tipo = c.getString('tipo') || 'indefinido'
    porTipo[tipo] = (porTipo[tipo] || 0) + 1
    if (tipo === 'sistema') sistema[c.id] = true

    const nome = String(c.getString('name') || '').trim()
    if (!nome || /^cliente\s+allpremmy/i.test(nome) || nome.length < 3) semNome++
    const tel = String(c.getString('phone_digits') || '')
    if (tel.length >= 12) comTelefone++
    else semTelefone++
    if (c.getString('email')) comEmail++
    if (c.getString('doc')) comDoc++
    if (c.getBool('recompra_paused')) pausados++
    if (c.getBool('comprou_perfume')) comprouPerfume++
    const seg = c.getString('segment') || 'nao_definido'
    porSegmento[seg] = (porSegmento[seg] || 0) + 1
  }

  // ---- pedidos reais (sem o balcão e sem cancelado) ----
  let pedidosReais = 0
  let receita = 0
  let pedidosBalcao = 0
  const compradores = {}
  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    if (o.getString('status') === 'cancelado') continue
    const cid = o.getString('contact')
    if (cid && sistema[cid]) {
      pedidosBalcao++
      continue
    }
    pedidosReais++
    receita += o.getFloat('total') || 0
    if (cid) compradores[cid] = (compradores[cid] || 0) + 1
  }

  const totalCompradores = Object.keys(compradores).length
  let recompra = 0
  for (const cid in compradores) if (compradores[cid] > 1) recompra++

  // ---- RFM ----
  const rfm = {}
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (sistema[c.id]) continue
    const s = c.getString('rfm_segmento') || 'sem_compra'
    rfm[s] = (rfm[s] || 0) + 1
  }

  // ---- fila de recuperação: sem nome, mas com telefone válido ----
  const recuperaveis = []
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (c.getString('tipo') !== 'sem_nome') continue
    const tel = String(c.getString('phone_digits') || '')
    recuperaveis.push({
      id: c.id,
      name: c.getString('name'),
      phone: c.getString('phone') || tel,
      phone_digits: tel,
      valido: tel.length >= 12,
      comprou: !!compradores[c.id],
      created: c.getString('created'),
    })
  }

  // ---- o que cada grupo precisa para virar cliente de verdade ----
  const acoes = []
  const semNomeValido = recuperaveis.filter(function (r) {
    return r.valido
  }).length
  if (semNomeValido > 0) {
    acoes.push({
      prioridade: 1,
      titulo: 'Recuperar ' + semNomeValido + ' contatos sem nome',
      detalhe:
        'Falaram com a loja no WhatsApp e não informaram nome. Têm telefone válido: dá para puxar o nome na próxima conversa.',
      tela: 'Recuperação',
      rota: '/recuperacao',
    })
  }
  const indefinidos = porTipo['indefinido'] || 0
  if (indefinidos > 0) {
    acoes.push({
      prioridade: 2,
      titulo: 'Classificar ' + indefinidos + ' contatos sem rótulo',
      detalhe:
        'Não têm "Cliente" nem "For." no nome. É o grupo que precisa de confirmação antes de entrar em campanha.',
      tela: 'Contatos',
      rota: '/contatos',
    })
  }
  const nuncaCompraram = (rfm['sem_compra'] || 0) - 0
  if (nuncaCompraram > 0) {
    acoes.push({
      prioridade: 3,
      titulo: nuncaCompraram + ' contatos na base ainda sem compra registrada',
      detalhe:
        'A base é de 2019 e o ERP tem 8 meses: a maior parte dessas compras existe, só não está no sistema. Vale marcar quem o time lembra.',
      tela: 'Contatos',
      rota: '/contatos',
    })
  }

  return e.json(200, {
    base: {
      total: contatos.length,
      por_tipo: porTipo,
      por_segmento: porSegmento,
      com_telefone: comTelefone,
      sem_telefone: semTelefone,
      sem_nome: semNome,
      com_email: comEmail,
      com_documento: comDoc,
      pausados: pausados,
      comprou_perfume: comprouPerfume,
    },
    vendas: {
      pedidos: pedidosReais,
      pedidos_balcao: pedidosBalcao,
      receita: Math.round(receita * 100) / 100,
      ticket_medio: pedidosReais > 0 ? Math.round((receita / pedidosReais) * 100) / 100 : 0,
      compradores: totalCompradores,
      recompradores: recompra,
      taxa_recompra:
        totalCompradores > 0 ? Math.round((recompra / totalCompradores) * 1000) / 10 : 0,
    },
    rfm: rfm,
    recuperaveis: recuperaveis.length,
    recuperaveis_validos: semNomeValido,
    fila_recuperacao: recuperaveis.slice(0, 200),
    acoes: acoes,
  })
})

// POST /backend/v1/crm/base/nome — salva o nome de um contato sem nome.
// É a ação de recuperação: o vendedor descobre o nome na conversa e grava aqui.
routerAdd('POST', '/backend/v1/crm/base/nome', (e) => {
  if (!e.auth) throw new ForbiddenError('Faça login.')
  const role = e.auth.getString('role')
  if (role !== 'admin') throw new ForbiddenError('Somente administrador.')

  const body = e.requestInfo().body || {}
  const id = String(body.id || '')
  const nome = String(body.nome || '').trim()
  const tipo = String(body.tipo || 'cliente')
  if (!id) throw new BadRequestError('Contato não informado.')
  if (nome.length < 3) throw new BadRequestError('Informe o nome (mínimo 3 letras).')

  let c = null
  try {
    c = $app.findRecordById('contacts', id)
  } catch (_) {
    throw new NotFoundError('Contato não encontrado.')
  }
  c.set('name', nome.slice(0, 120))
  c.set('tipo', tipo === 'fornecedor' ? 'fornecedor' : 'cliente')
  if (c.getString('tipo') === 'fornecedor') {
    c.set('recompra_paused', true)
    c.set('recompra_next_at', '')
  }
  $app.save(c)
  return e.json(200, { ok: true, id: c.id, name: c.getString('name'), tipo: c.getString('tipo') })
})
