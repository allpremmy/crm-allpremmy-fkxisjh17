// GET /backend/v1/app/eu — perfil do cliente logado: nome, tier e situação do pedido de revenda.
routerAdd('GET', '/backend/v1/app/eu', (e) => {
  let userRec = null
  const auth = e.request.header.get('Authorization') || ''
  if (auth.indexOf('Bearer ') === 0) {
    try {
      userRec = $app.findAuthRecordByToken(auth.slice(7))
    } catch (_) {
      userRec = null
    }
  }
  if (!userRec) throw new UnauthorizedError('Sessão expirada. Entre novamente.')

  const tier = userRec.getString('tier') || 'varejo'
  const approved = userRec.getBool('tier_approved')
  let status = 'varejo'
  if (tier === 'revendedor' && approved) status = 'aprovado'
  else if (tier === 'revendedor') status = 'em_analise'

  // PAPEL: é o que decide se o app mostra a área do vendedor. O MESMO app
  // atende cliente e vendedor — o que muda é o `role` da conta. Sem este
  // campo o app não tem como saber, e o vendedor cairia na loja como cliente.
  // padrão CLIENTE: quem não tem role explícito é cliente, nunca vendedor.
  // Antes o padrão era 'vendedor' e isso mostrava a área de vendas para quem só
  // queria comprar. Decisão do dono (15/11): o app é de CLIENTE e REVENDEDOR;
  // vendedor trabalha no CRM.
  const role = userRec.getString('role') || 'cliente'

  return e.json(200, {
    id: userRec.id,
    name: userRec.getString('name'),
    email: userRec.email(),
    phone: userRec.getString('phone'),
    company: userRec.getString('company'),
    doc: userRec.getString('doc'),
    city: userRec.getString('city'),
    tier: tier,
    tier_approved: approved,
    status: status,
    discount_pct: tier === 'revendedor' && approved ? 35 : 0,
    requested_at: userRec.getString('tier_requested_at') || '',
    // admin e vendedor veem a área de vendas; só admin vê o time todo
    role: role,
    eh_vendedor: role === 'admin' || role === 'vendedor',
    eh_admin: role === 'admin',
  })
})
