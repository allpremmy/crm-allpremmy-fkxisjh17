// GET /backend/v1/app/pedidos/{code}?phone=85999999999
// Rastreio do pedido dentro do app (padrão Hering/Aramis).
// Regra de segurança: exige o telefone do comprador, para que ninguém veja
// pedido de outra pessoa só sabendo o código. Aceita também o token da sessão
// quando o pedido tem dono.
routerAdd('GET', '/backend/v1/app/pedidos/{code}', (e) => {
  const code = String(e.request.pathValue('code') || '').trim()
  if (!code) throw new BadRequestError('Informe o código do pedido.')
  const q = e.request.url.query()
  const tel = String(q.get('phone') || '').replace(/\D/g, '')

  let pedido = null
  try {
    pedido = $app.findFirstRecordByFilter('orders', 'code = {:c}', { c: code })
  } catch (_) {
    throw new NotFoundError('Pedido não encontrado.')
  }

  // confere o telefone (ou o dono do pedido)
  let autorizado = false
  const dono = pedido.getString('owner')
  const auth = e.request.header.get('Authorization') || ''
  if (dono && auth.indexOf('Bearer ') === 0) {
    try {
      const u = $app.findAuthRecordByToken(auth.slice(7))
      if (u && u.id === dono) autorizado = true
    } catch (_) {}
  }
  if (!autorizado && tel.length >= 10) {
    let digitos = tel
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
    try {
      const c = $app.findRecordById('contacts', pedido.getString('contact'))
      if (c.getString('phone_digits') === digitos) autorizado = true
    } catch (_) {}
  }
  if (!autorizado) {
    throw new ForbiddenError('Confirme o WhatsApp do pedido para ver o rastreio.')
  }

  // histórico de etapas
  const etapas = []
  try {
    const hist = $app.findRecordsByFilter('order_tracking', 'pedido = {:p}', 'created', 100, 0, {
      p: pedido.id,
    })
    for (let i = 0; i < hist.length; i++) {
      etapas.push({
        etapa: hist[i].getString('etapa'),
        descricao: hist[i].getString('descricao'),
        em: hist[i].getString('created'),
        codigo: hist[i].getString('codigo_rastreio'),
      })
    }
  } catch (err) {
    $app
      .logger()
      .warn(
        'rastreio historico falhou',
        'pedido',
        pedido.id,
        'err',
        String(err && err.message ? err.message : err),
      )
  }

  // garante pelo menos a etapa atual, mesmo sem histórico gravado
  if (etapas.length === 0) {
    etapas.push({
      etapa: pedido.getString('etapa_entrega') || 'recebido',
      descricao: 'Pedido registrado.',
      em: pedido.getString('etapa_atualizada_em') || pedido.getString('created'),
      codigo: pedido.getString('codigo_rastreio') || '',
    })
  }

  // itens
  const itens = []
  try {
    const linhas = $app.findRecordsByFilter('order_items', 'order = {:o}', '', 100, 0, {
      o: pedido.id,
    })
    for (let i = 0; i < linhas.length; i++) {
      itens.push({
        descricao: linhas[i].getString('description'),
        tamanho: linhas[i].getString('size'),
        qty: linhas[i].getFloat('qty'),
        preco: linhas[i].getFloat('unit_price'),
      })
    }
  } catch (_) {}

  // loja de retirada, quando houver
  let loja = null
  const lojaId = pedido.getString('store_unit')
  if (lojaId) {
    try {
      const l = $app.findRecordById('store_units', lojaId)
      loja = {
        nome: l.getString('nome'),
        endereco: l.getString('endereco'),
        bairro: l.getString('bairro'),
        cidade: l.getString('cidade'),
        horario: l.getString('horario'),
      }
    } catch (_) {}
  }

  const etapa =
    pedido.getString('etapa_entrega') ||
    (pedido.getString('status') === 'entregue' ? 'entregue' : 'recebido')

  return e.json(200, {
    code: pedido.getString('code'),
    total: pedido.getFloat('total'),
    status: pedido.getString('status'),
    etapa: etapa,
    etapa_em: pedido.getString('etapa_atualizada_em'),
    pagina_atualizada: new DateTime().string(),
    entrega_tipo: pedido.getString('entrega_tipo') || 'entrega',
    frete_valor: pedido.getFloat('frete_valor'),
    frete_prazo: pedido.getInt('frete_prazo'),
    frete_servico: pedido.getString('frete_servico'),
    codigo_rastreio: pedido.getString('codigo_rastreio'),
    endereco: pedido.getString('endereco'),
    loja: loja,
    itens: itens,
    etapas: etapas,
  })
})
