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
    })
  }
  return e.json(200, { items: items })
})

// GET /backend/v1/app/frete?cep=61600000&total=199.90
// Simula frete e prazo ANTES de fechar a compra (padrão Hering/Reserva).
// O cálculo é sempre no servidor: o app nunca inventa valor de frete.
routerAdd('GET', '/backend/v1/app/frete', (e) => {
  // o PocketBase expõe os parâmetros em e.request.url.query(), não em
  // requestInfo().url (que é undefined e derrubava a rota com TypeError).
  const q = e.request.url.query()
  const cep = String(q.get('cep') || '').replace(/\D/g, '')
  const total = parseFloat(String(q.get('total') || '0')) || 0

  if (cep.length !== 8) {
    throw new BadRequestError('Informe um CEP válido com 8 dígitos.')
  }

  const zonas = $app.findRecordsByFilter('shipping_zones', 'ativa = true', 'ordem', 50, 0)

  // escolhe a faixa mais específica: prefixo mais longo que casa com o CEP
  let escolhida = null
  let melhorPrefixo = -1
  for (let i = 0; i < zonas.length; i++) {
    const z = zonas[i]
    if (z.getBool('retirada_loja')) continue
    const prefixo = String(z.getString('cep_prefixo') || '')
    if (!prefixo) continue
    if (cep.indexOf(prefixo) === 0 && prefixo.length > melhorPrefixo) {
      escolhida = z
      melhorPrefixo = prefixo.length
    }
  }

  // se nenhuma faixa casar, usa a última (mais ampla) que estiver ativa
  if (!escolhida) {
    for (let i = zonas.length - 1; i >= 0; i--) {
      if (!zonas[i].getBool('retirada_loja')) {
        escolhida = zonas[i]
        break
      }
    }
  }
  if (!escolhida) {
    return e.json(200, {
      cep: cep,
      disponivel: false,
      mensagem: 'Ainda não entregamos nesse CEP. Você pode retirar na loja.',
      opcoes: [],
    })
  }

  const valorZona = escolhida.getFloat('valor') || 0
  const gratisAcima = escolhida.getFloat('frete_gratis_acima') || 0
  const valorFinal = gratisAcima > 0 && total >= gratisAcima ? 0 : valorZona

  // opção de retirada (sempre disponível quando existe loja que permite)
  const opcoes = []
  const temRetirada = $app.findRecordsByFilter(
    'store_units',
    'ativa = true && retirada = true',
    'ordem',
    5,
    0,
  )
  if (temRetirada.length > 0) {
    opcoes.push({
      tipo: 'retirada',
      servico: 'Retirar na loja',
      valor: 0,
      prazo_dias: 1,
      lojas: temRetirada.length,
      observacao: 'Sem custo. Avisamos quando estiver pronto.',
    })
  }

  opcoes.push({
    tipo: 'entrega',
    servico: escolhida.getString('nome'),
    valor: Math.round(valorFinal * 100) / 100,
    prazo_dias: escolhida.getInt('prazo_dias') || 5,
    frete_gratis_acima: gratisAcima,
    economizou: valorZona > valorFinal ? Math.round((valorZona - valorFinal) * 100) / 100 : 0,
    observacao:
      gratisAcima > 0 && total < gratisAcima
        ? 'Frete grátis a partir de R$ ' + gratisAcima.toFixed(2).replace('.', ',')
        : '',
  })

  return e.json(200, {
    cep: cep,
    disponivel: true,
    total_compra: total,
    opcoes: opcoes,
  })
})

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
