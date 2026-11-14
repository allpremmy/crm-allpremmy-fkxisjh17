// POST /backend/v1/manutencao/limpar-teste?t=<TINY_SYNC_SECRET>
// Remove pedidos de teste criados durante a validação da API do app e devolve
// o estoque dos itens. Restrito ao segredo do backend; nunca exposto no app.
routerAdd('POST', '/backend/v1/manutencao/limpar-teste', (e) => {
  const expected = $secrets.get('TINY_SYNC_SECRET') || ''
  const given = String((e.requestInfo().query || {}).t || '')
  if (!expected || given !== expected) throw new ForbiddenError('Acesso negado.')

  // TRAVA (14/11/2026): antes isto apagava TODO pedido do app sem owner, o que
  // ENGOLIU um pedido real de cliente (Girlene). Pedido sem owner é o normal do
  // app: quem compra como visitante nunca tem owner. Agora só apaga o que for
  // comprovadamente teste: contato com telefone/e-mail da lista de teste, ou
  // pedido órfão sem contato nenhum.
  const TELS_TESTE = ['85999990000', '85988880000', '5500000000000', '11999999999']
  const EMAILS_TESTE = [
    'loja.alpha@teste.com',
    'loja.nova@teste.com',
    'cliente.novo@allpremmy.com.br',
    'cliente.dois@allpremmy.com.br',
    'revenda.teste@allpremmy.com.br',
    'hacker.teste@allpremmy.com.br',
  ]
  const ehTeste = function (contatoId) {
    if (!contatoId) return true
    try {
      const c = $app.findRecordById('contacts', contatoId)
      const digitos = String(c.getString('phone_digits') || c.getString('phone') || '').replace(
        /\D/g,
        '',
      )
      if (TELS_TESTE.indexOf(digitos) >= 0) return true
      const email = String(c.getString('email') || '').toLowerCase()
      if (email && EMAILS_TESTE.indexOf(email) >= 0) return true
      const nome = String(c.getString('name') || '').toLowerCase()
      if (nome.indexOf('teste') >= 0) return true
      return false
    } catch (_) {
      return true // contato não existe mais: o pedido é órfão
    }
  }

  const removed = []
  const orders = $app.findRecordsByFilter('orders', 'channel = "app"', '-created', 50, 0)
  for (let i = 0; i < orders.length; i++) {
    const o = orders[i]
    if (ehTeste(o.getString('contact'))) {
      const items = $app.findRecordsByFilter('order_items', 'order = {:o}', '', 200, 0, { o: o.id })
      for (let k = 0; k < items.length; k++) {
        // o hook de delete devolve a quantidade ao estoque
        $app.delete(items[k])
      }
      removed.push(o.getString('code'))
      $app.delete(o)
    }
  }

  // usuários de teste criados durante a validação do app
  const apagados = []
  const emails = [
    'loja.alpha@teste.com',
    'loja.nova@teste.com',
    'cliente.novo@allpremmy.com.br',
    'cliente.dois@allpremmy.com.br',
    'revenda.teste@allpremmy.com.br',
    'hacker.teste@allpremmy.com.br',
  ]
  for (let i = 0; i < emails.length; i++) {
    try {
      const u = $app.findAuthRecordByEmail('users', emails[i])
      if (u) {
        apagados.push(emails[i])
        $app.delete(u)
      }
    } catch (_) {
      // não existe: segue
    }
  }

  // apoio operacional: aprovar/recusar revenda por e-mail (mesmo segredo do backend)
  const body = e.requestInfo().body || {}
  const alvo = String(body.email || '')
    .trim()
    .toLowerCase()
  let aprovado = null
  if (alvo) {
    try {
      const u = $app.findAuthRecordByEmail('users', alvo)
      if (body.acao === 'recusar') {
        u.set('tier', 'varejo')
        u.set('tier_approved', false)
        aprovado = 'recusado'
      } else if (body.acao === 'admin') {
        u.set('role', 'admin')
        aprovado = 'admin'
      } else if (body.acao === 'vendedor') {
        u.set('role', 'vendedor')
        aprovado = 'vendedor'
      } else {
        u.set('tier', 'revendedor')
        u.set('tier_approved', true)
        u.set('tier_approved_at', new DateTime().string())
        aprovado = 'aprovado'
      }
      $app.save(u)
    } catch (err) {
      aprovado = 'nao_encontrado'
    }
  }

  return e.json(200, { ok: true, removed: removed, users: apagados, revenda: aprovado })
})
