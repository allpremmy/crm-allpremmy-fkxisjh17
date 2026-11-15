// GET /backend/v1/app/lojas — lojas físicas onde o cliente pode retirar.
routerAdd('GET', '/backend/v1/app/lojas', (e) => {
  const lojas = $app.findRecordsByFilter('store_units', 'ativa = true', 'ordem', 50, 0)
  const items = []
  for (let i = 0; i < lojas.length; i++) {
    const l = lojas[i]
    items.push({
      id: l.id,
      nome: l.getString('nome'),
      endereco: l.getString('endereco'),
      bairro: l.getString('bairro'),
      cidade: l.getString('cidade'),
      uf: l.getString('uf'),
      cep: l.getString('cep'),
      telefone: l.getString('telefone'),
      horario: l.getString('horario'),
      observacao: l.getString('observacao'),
      retirada: l.getBool('retirada'),
      // localizador (padrão Hering/Reserva): o cliente precisa saber ONDE e
      // COMO chegar, não só que a loja existe
      latitude: l.getFloat('latitude') || 0,
      longitude: l.getFloat('longitude') || 0,
      whatsapp: l.getString('whatsapp') || '',
    })
  }
  return e.json(200, { items: items })
})

// A rota GET /backend/v1/app/frete vive em app_frete_provedor.js desde
// 14/11/2026, quando entrou a integração com Melhor Envio / SuperFrete.
// Só pode existir UM routerAdd por caminho: manter cópia aqui quebraria o build.

// POST /backend/v1/app/avise-me — "avise-me quando chegar" (padrão Hering).
// Grava o interesse na peça esgotada e cria o contato no CRM, para o time
// avisar quando a reposição entrar em vez de perder a venda em silêncio.
routerAdd('POST', '/backend/v1/app/avise-me', (e) => {
  const body = e.requestInfo().body || {}
  const produtoId = String(body.produto_id || '')
  const tamanho = String(body.tamanho || '').slice(0, 10)
  const nome = String(body.nome || '')
    .trim()
    .slice(0, 120)
  const telefone = String(body.telefone || '')
    .trim()
    .slice(0, 30)
  const email = String(body.email || '')
    .trim()
    .slice(0, 120)

  if (!produtoId) throw new BadRequestError('Peça não informada.')
  const digits = telefone.replace(/\D/g, '')
  if (digits.length < 10) throw new BadRequestError('Informe um WhatsApp com DDD.')
  if (nome.length < 2) throw new BadRequestError('Informe seu nome.')

  let produto = null
  try {
    produto = $app.findRecordById('products', produtoId)
  } catch (_) {
    throw new NotFoundError('Peça não encontrada.')
  }

  let digitos = digits
  if (digitos.indexOf('55') !== 0 || digitos.length < 12) {
    if (digitos.length === 10) {
      const p = digitos.charAt(2)
      digitos =
        '55' +
        (p === '6' || p === '7' || p === '8' || p === '9'
          ? digitos.slice(0, 2) + '9' + digitos.slice(2)
          : digitos)
    } else if (digitos.length === 11) {
      digitos = '55' + digitos
    }
  }

  // já pediu? não duplica
  try {
    const ja = $app.findFirstRecordByFilter(
      'waitlist',
      'produto = {:p} && phone_digits = {:t} && tamanho = {:s}',
      { p: produtoId, t: digitos, s: tamanho },
    )
    if (ja) return e.json(200, { ok: true, repetido: true })
  } catch (_) {}

  // contato: reusa pelo telefone, senão cria
  let contato = null
  try {
    contato = $app.findFirstRecordByFilter('contacts', 'phone_digits = {:d}', { d: digitos })
  } catch (_) {
    contato = null
  }
  if (!contato) {
    contato = new Record($app.findCollectionByNameOrId('contacts'))
    contato.set('name', nome)
    contato.set('phone', telefone)
    contato.set('phone_digits', digitos)
    if (email) contato.set('email', email)
    contato.set('source', 'app')
    contato.set('kind', 'pessoa_fisica')
    contato.set('tipo', 'cliente')
    contato.set('notes', ('Pediu aviso de reposição: ' + produto.getString('name')).slice(0, 4000))
    $app.save(contato)
  }

  const col = $app.findCollectionByNameOrId('waitlist')
  const r = new Record(col)
  r.set('produto', produtoId)
  if (tamanho) r.set('tamanho', tamanho)
  r.set('nome', nome)
  r.set('telefone', telefone)
  r.set('phone_digits', digitos)
  if (email) r.set('email', email)
  r.set('origem', 'app')
  r.set('token', $security.randomString(24))
  r.set('contact', contato.id)
  $app.save(r)

  return e.json(201, {
    ok: true,
    id: r.id,
    mensagem: 'Avisamos você no WhatsApp assim que chegar.',
  })
})
