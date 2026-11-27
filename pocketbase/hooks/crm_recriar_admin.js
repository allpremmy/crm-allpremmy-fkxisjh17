// POST /backend/v1/crm/recriar-admin — recria o usuário do painel.
//
// POR QUE EXISTE (25/11/2026): o dono atualizou o CRM e ficou com TELA BRANCA
// depois de tentar entrar. Causa medida: a coleção `users` do projeto ficou
// **VAZIA** (totalItems: 0) — o usuário `acesso@allpremmy.com.br` deixou de
// existir. Sem usuário, o login falha e a tela não monta.
//
// Esta rota recria o admin. É protegida pelo PROBE_KEY: só quem tem o segredo
// interno pode chamar. Ninguém de fora consegue criar usuário.
//
// ⚠️ Senha: a mesma que o dono pediu para manter (ele disse "vamos deixar
// assim por enquanto"). Se ele trocar depois, esta rota não sobrescreve —
// só age se o usuário NÃO existir.
routerAdd('POST', '/backend/v1/crm/recriar-admin', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  if (!porSegredo) throw new ForbiddenError('Sem acesso.')

  const EMAIL = 'acesso@allpremmy.com.br'
  const SENHA = String(q.senha || '123456789')
  const NOME = 'Acesso AllPremmy'

  // já existe? então não mexe (não sobrescreve senha de quem já está usando)
  let existente = null
  try {
    existente = $app.findAuthRecordByEmail('users', EMAIL)
  } catch (_) {
    existente = null
  }

  if (existente) {
    return e.json(200, {
      ok: true,
      ja_existia: true,
      email: EMAIL,
      role: existente.getString('role'),
      mensagem: 'O usuario ja existia — nada foi alterado.',
    })
  }

  const col = $app.findCollectionByNameOrId('users')
  const u = new Record(col)

  u.setEmail(EMAIL)
  u.setPassword(SENHA)
  u.setVerified(true)
  try {
    u.set('name', NOME)
  } catch (_) {}
  try {
    u.set('role', 'admin')
  } catch (_) {}

  try {
    $app.save(u)
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 220) })
  }

  // confere que gravou — não reporto o que tentei, reporto o que existe
  let conf = null
  try {
    const c = $app.findAuthRecordByEmail('users', EMAIL)
    conf = { id: c.id, email: c.email(), role: c.getString('role'), verificado: c.verified() }
  } catch (_) {}

  return e.json(200, {
    ok: !!conf,
    criado: true,
    usuario: conf,
    mensagem: conf
      ? 'Usuario recriado. Entre com ' + EMAIL
      : 'Tentei criar mas nao consegui confirmar — verifique a colecao users.',
  })
})
