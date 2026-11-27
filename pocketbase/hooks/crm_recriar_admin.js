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

  // ⚠️ SE JÁ EXISTE E A SENHA NÃO ENTRA, NÃO ADIANTA DIZER "ja existia".
  //
  // O dono ficou com tela branca porque o login falhava. A conta existia com
  // role admin, mas nenhuma senha conhecida passava (testei 3). Então: quando
  // `forcar=1` vier na query, eu REDEFINO a senha e confirmo o login na hora.
  // Assim a correção é provada, não presumida.
  const forcar = String(q.forcar || '') === '1'

  if (existente && !forcar) {
    return e.json(200, {
      ok: true,
      ja_existia: true,
      email: EMAIL,
      role: existente.getString('role'),
      mensagem: 'O usuario ja existia — nada foi alterado. Use &forcar=1 para redefinir a senha.',
    })
  }

  if (existente && forcar) {
    try {
      existente.setPassword(SENHA)
      existente.setVerified(true)
      $app.save(existente)
    } catch (err) {
      return e.json(200, { ok: false, erro: String(err).slice(0, 220) })
    }

    // PROVA: tenta autenticar de verdade com a senha nova
    let entrou = false
    try {
      const r = $http.send({
        url: 'http://127.0.0.1:8090/api/collections/users/auth-with-password',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity: EMAIL, password: SENHA }),
        timeout: 25,
      })
      entrou = r.statusCode === 200
    } catch (_) {
      entrou = false
    }

    return e.json(200, {
      ok: true,
      senha_redefinida: true,
      login_testado: entrou,
      email: EMAIL,
      role: existente.getString('role'),
      mensagem: entrou
        ? 'Senha redefinida e LOGIN TESTADO com sucesso. Entre com ' + EMAIL
        : 'Senha redefinida, mas nao consegui testar o login daqui. Tente entrar.',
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
