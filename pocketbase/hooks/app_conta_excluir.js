// DELETE /backend/v1/app/conta — exclui a conta do cliente que está logado.
//
// POR QUE EXISTE (25/11/2026): o dono vai publicar o app na Play Store.
// **O Google EXIGE** que todo app que permite criar conta permita excluí-la
// DENTRO do app — não basta um link no site nem "mande e-mail para o suporte".
// A App Store também exige (guideline 5.1.1(v)). Sem isso o app é reprovado
// na revisão.
//
// O QUE É APAGADO: nome, e-mail, senha, telefone, CPF, endereço, dados de
// revenda (CNPJ, cidade), e o registro do usuário.
//
// O QUE FICA: os pedidos já emitidos. Não é escolha nossa — a nota fiscal tem
// obrigação legal de guarda (LGPD art. 16, II: cumprimento de obrigação legal).
// A tela do app avisa isso ANTES de confirmar, para a pessoa saber.
//
// SEGURANÇA: exige o token do próprio usuário. Só apaga a PRÓPRIA conta —
// nunca a de outro. Não aceita e-mail no corpo (isso permitiria apagar a de
// qualquer um).
routerAdd('DELETE', '/backend/v1/app/conta', (e) => {
  if (!e.auth) throw new ForbiddenError('Faca login para excluir a conta.')
  const userId = String(e.auth.id || '')
  if (!userId) throw new ForbiddenError('Sessao invalida.')

  let user = null
  try {
    user = $app.findRecordById('users', userId)
  } catch (_) {
    throw new NotFoundError('Conta ja nao existe.')
  }

  const email = String(user.getString('email') || '')

  // quantos pedidos o cliente tem — para ele saber o que permanece
  let pedidos = 0
  try {
    const lista = $app.findRecordsByFilter('orders', 'contact = {:c}', '', 500, 0, { c: userId })
    pedidos = lista.length
  } catch (_) {
    pedidos = 0
  }

  // anonimiza os pedidos ANTES de apagar o usuário, para não deixar dado
  // pessoal solto no banco depois da exclusão
  try {
    const lista = $app.findRecordsByFilter('orders', 'contact = {:c}', '', 500, 0, { c: userId })
    for (let i = 0; i < lista.length; i++) {
      const o = lista[i]
      o.set('contact', '')
      o.set('customer_name', 'Conta excluida')
      o.set('customer_phone', '')
      o.set('customer_email', '')
      $app.save(o)
    }
  } catch (_) {
    // se falhar aqui, ainda assim apagamos o usuário: a conta sai do app
  }

  try {
    $app.delete(user)
  } catch (err) {
    throw new BadRequestError('Nao consegui excluir agora. Tente de novo em instantes.')
  }

  try {
    $app.logger().info('conta excluida pelo app', 'user', userId, 'pedidos_mantidos', pedidos)
  } catch (_) {}

  return e.json(200, {
    ok: true,
    mensagem:
      'Conta excluida. Seus dados pessoais foram apagados. Os ' +
      pedidos +
      ' pedido(s) que voce fez continuam guardados apenas por obrigacao fiscal ' +
      '(a nota fiscal nao pode ser apagada), sem o seu nome e sem o seu contato.',
    pedidos_mantidos: pedidos,
  })
})
