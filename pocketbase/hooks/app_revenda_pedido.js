// POST /backend/v1/app/revenda — pedido de acesso de revenda feito pelo próprio cliente.
// Não aprova nada: grava os dados e marca tier=revendedor com tier_approved=false,
// que é o que a tela Revendedores do CRM usa para listar quem espera aprovação.
routerAdd('POST', '/backend/v1/app/revenda', (e) => {
  const body = e.requestInfo().body || {}

  // ---- identifica o usuário logado (obrigatório: o desconto é da conta) ----
  let userRec = null
  const auth = e.request.header.get('Authorization') || ''
  if (auth.indexOf('Bearer ') === 0) {
    try {
      userRec = $app.findAuthRecordByToken(auth.slice(7))
    } catch (_) {
      userRec = null
    }
  }
  if (!userRec) {
    throw new BadRequestError('Entre na sua conta para pedir acesso de revenda.')
  }

  const company = String(body.company || '')
    .trim()
    .slice(0, 120)
  const doc = String(body.doc || '').replace(/\D/g, '')
  const city = String(body.city || '')
    .trim()
    .slice(0, 80)
  const phone = String(body.phone || '')
    .trim()
    .slice(0, 30)
  const note = String(body.note || '')
    .trim()
    .slice(0, 500)

  if (company.length < 2) throw new BadRequestError('Informe o nome da loja ou empresa.')
  if (doc.length !== 11 && doc.length !== 14) {
    throw new BadRequestError('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).')
  }
  if (phone.replace(/\D/g, '').length < 10) throw new BadRequestError('Informe um WhatsApp válido.')

  const already = userRec.getString('tier') === 'revendedor' && userRec.getBool('tier_approved')
  if (already) {
    return e.json(200, { ok: true, status: 'ja_aprovado' })
  }

  const rec = $app.findRecordById('users', userRec.id)
  rec.set('company', company)
  rec.set('doc', doc)
  rec.set('city', city)
  rec.set('phone', phone)
  if (note) rec.set('tier_note', note)
  rec.set('tier', 'revendedor')
  rec.set('tier_approved', false)
  rec.set('tier_requested_at', new DateTime().string())
  $app.save(rec)

  return e.json(200, {
    ok: true,
    status: 'em_analise',
    message: 'Recebemos seu pedido. A equipe AllPremmy responde pelo WhatsApp.',
  })
})
