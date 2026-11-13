// Cadastro do app: todo mundo que se cadastra entra como varejo, NUNCA como
// revendedor aprovado. A promoção é feita pela equipe no CRM (tela Revendedores).
// O app é público: sem esta trava, qualquer um envia tier_approved no corpo e
// ganha 35% de desconto.
//
// Importante: mexer em `e.requestInfo().body` não basta — o valor já foi copiado
// para o record. O certo é sobrescrever no próprio record, antes do e.next().
onRecordCreateRequest((e) => {
  // criado por alguém autenticado (admin pelo CRM): respeita o que foi enviado
  if (e.auth) return e.next()

  e.record.set('role', 'vendedor')
  e.record.set('tier', 'varejo')
  e.record.set('tier_approved', false)
  e.record.set('tier_approved_at', null)
  e.record.set('tier_requested_at', null)

  return e.next()
}, 'users')
