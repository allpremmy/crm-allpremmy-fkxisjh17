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

  // BUG CORRIGIDO em 15/11/2026: aqui estava `role = 'vendedor'`, então TODO
  // cliente que criava conta no app nascia como VENDEDOR e passava a ver o
  // painel de vendas (meta, comissão, ranking do time). Verificado no banco:
  // dos 10 usuários, 6 eram "vendedor" e a maioria era conta de cliente.
  //
  // A confusão era conceitual, e vale registrar para não voltar:
  //   role = QUEM A PESSOA É (cliente | vendedor | admin) -> dá ACESSO
  //   tier = QUE PREÇO ELA PAGA (varejo | revendedor)     -> dá DESCONTO
  // "Revendedor" é preço, não cargo. Um cliente pode ser revendedor sem ser
  // funcionário, e um funcionário pode comprar no varejo.
  e.record.set('role', 'cliente')
  e.record.set('tier', 'varejo')
  e.record.set('tier_approved', false)
  e.record.set('tier_approved_at', null)
  e.record.set('tier_requested_at', null)

  return e.next()
}, 'users')
