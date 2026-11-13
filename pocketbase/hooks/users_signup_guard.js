// Cadastro do app: todo mundo que se cadastra entra como varejo, NUNCA como
// revendedor aprovado. A promoção para revendedor é feita pela equipe no CRM.
// Sem este hook, a regra de criação aceita `role: "vendedor"` no corpo e o app
// é público: qualquer um poderia enviar tier/tier_approved e ganhar 35% off.
onRecordCreateRequest((e) => {
  if (e.auth) {
    // criado por um admin pelo CRM: nada a limpar
    return e.next()
  }
  const info = e.requestInfo()
  const body = info.body || {}
  // só a equipe cria usuários autenticados; cadastro público é sempre varejo
  body.role = 'vendedor'
  body.tier = 'varejo'
  body.tier_approved = false
  delete body.tier_approved_at
  return e.next()
}, 'users')
