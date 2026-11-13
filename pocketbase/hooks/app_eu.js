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
  })
})
