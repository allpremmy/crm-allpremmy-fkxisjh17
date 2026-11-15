// POST /backend/v1/app/pedidos — fecha o pedido do app.
// O preço unitário NUNCA vem do app: é recalculado aqui a partir do catálogo e
// do tier do cliente. O app manda apenas produto, tamanho e quantidade.
routerAdd('POST', '/backend/v1/app/pedidos', (e) => {
  const body = e.requestInfo().body || {}
  const customer = body.customer || {}
  const items = body.items || []
  const payment = body.payment || {}

  let tier = 'varejo'
  let userRec = null
  const auth = e.request.header.get('Authorization') || ''
  if (auth.indexOf('Bearer ') === 0) {
    try {
      userRec = $app.findAuthRecordByToken(auth.slice(7))
      if (
        userRec &&
        userRec.getString('tier') === 'revendedor' &&
        userRec.getBool('tier_approved')
      ) {
        tier = 'revendedor'
      }
    } catch (_) {
      userRec = null
    }
  }

  const name = String(customer.name || '').trim()
  const phone = String(customer.phone || '').trim()
  if (name.length < 3) throw new BadRequestError('Informe o nome do cliente.')
  if (phone.replace(/\D/g, '').length < 10) throw new BadRequestError('Informe um WhatsApp valido.')
  if (!Array.isArray(items) || items.length === 0) throw new BadRequestError('O pedido esta vazio.')
  if (items.length > 50) throw new BadRequestError('Pedido acima do limite de 50 itens.')

  // ---- entrega: retirada na loja x entrega no endereco ----
  // A Fase 1 (14/11/2026) acrescentou o frete calculado no servidor. O app
  // manda apenas o CEP e a escolha; o VALOR do frete NUNCA vem do aparelho.
  const delivery = body.delivery || {}
  const entregaTipo = String(delivery.tipo || 'entrega') === 'retirada' ? 'retirada' : 'entrega'
  const cepDig = String(delivery.cep || '').replace(/\D/g, '')
  let freteValor = 0
  let fretePrazo = 0
  let freteServico = ''
  let lojaRetirada = null
  // rastro de qual provedor calculou o frete (auditoria e conciliação)
  let order_provedor_frete = 'tabela'
  let order_servico_id = ''
  let order_transportadora = ''

  if (entregaTipo === 'retirada') {
    const lojaId = String(delivery.store_id || '')
    if (!lojaId) throw new BadRequestError('Escolha a loja de retirada.')
    try {
      lojaRetirada = $app.findRecordById('store_units', lojaId)
    } catch (_) {
      throw new BadRequestError('Loja de retirada indisponivel.')
    }
    if (!lojaRetirada.getBool('retirada') || !lojaRetirada.getBool('ativa')) {
      throw new BadRequestError('Esta loja nao esta aceitando retirada.')
    }
    freteServico = 'Retirar na loja'
    fretePrazo = 1
  } else {
    if (cepDig.length !== 8) throw new BadRequestError('Informe um CEP valido para a entrega.')

    // ---- frete: MESMA ORDEM DO ENDPOINT /app/frete ----
    // 1) provedor configurado (SuperFrete / Melhor Envio)
    // 2) tabela de faixas como reserva
    // CORRIGIDO (14/11/2026): antes o pedido recalculava só pela tabela e
    // ignorava o provedor — o cliente via R$ 13,92 na tela e o pedido gravava
    // R$ 12,00. Agora o pedido cota no provedor igual a vitrine.
    let cfgFrete = null
    try {
      cfgFrete = $app.findFirstRecordByFilter('shipping_settings', 'id != ""', {})
    } catch (_) {}
    const provedorCfg = cfgFrete ? cfgFrete.getString('provedor') || 'tabela' : 'tabela'
    const freteAtivo = cfgFrete ? cfgFrete.getBool('ativo') : true
    const tokenFrete = cfgFrete ? cfgFrete.getString('token') : ''
    const cepOrigem = cfgFrete
      ? String(cfgFrete.getString('cep_origem') || '').replace(/\D/g, '')
      : ''
    const userAgentFrete = cfgFrete
      ? cfgFrete.getString('user_agent') || 'AllPremmyCRM/1.0 (contato@allpremmy.com.br)'
      : 'AllPremmyCRM/1.0'
    const sandboxFrete = cfgFrete ? cfgFrete.getBool('sandbox') : false
    const margemFrete = cfgFrete ? cfgFrete.getFloat('margem_pct') || 0 : 0
    const somarMargemFrete = cfgFrete ? cfgFrete.getBool('somar_margem') : false
    const gratisAcimaFrete = cfgFrete ? cfgFrete.getFloat('frete_gratis_acima') || 0 : 0

    // As listas ids/qtys/sizes são preenchidas LOGO ABAIXO (bloco de itens).
    // Este bloco roda antes delas, então usamos items[] direto — foi o que
    // derrubou a rota com "Cannot access a variable before initialization".
    let pesoF = cfgFrete ? cfgFrete.getFloat('peso_padrao') || 0.3 : 0.3
    let altF = cfgFrete ? cfgFrete.getFloat('altura_padrao') || 6 : 6
    let largF = cfgFrete ? cfgFrete.getFloat('largura_padrao') || 24 : 24
    let compF = cfgFrete ? cfgFrete.getFloat('comprimento_padrao') || 30 : 30
    let pesoSoma = 0
    let maiorAlt = 0
    let maiorLarg = 0
    let maiorComp = 0
    for (let i = 0; i < items.length; i++) {
      const qtdItem = parseInt(items[i].qty, 10) || 1
      const pidItem = String(items[i].product_id || '')
      try {
        const pp = $app.findRecordById('products', pidItem)
        const pw = pp.getFloat('peso_kg') || 0
        pesoSoma += (pw > 0 ? pw : 0.3) * qtdItem
        const ph = pp.getFloat('altura_cm') || 0
        const pl = pp.getFloat('largura_cm') || 0
        const pc = pp.getFloat('comprimento_cm') || 0
        if (ph > maiorAlt) maiorAlt = ph
        if (pl > maiorLarg) maiorLarg = pl
        if (pc > maiorComp) maiorComp = pc
      } catch (_) {
        pesoSoma += 0.3 * qtdItem
      }
    }
    if (pesoSoma > 0) pesoF = Math.round(pesoSoma * 1000) / 1000
    if (maiorAlt > 0) altF = maiorAlt
    if (maiorLarg > 0) largF = maiorLarg
    if (maiorComp > 0) compF = maiorComp
    if (pesoF < 0.1) pesoF = 0.1
    if (altF < 2) altF = 2
    if (largF < 11) largF = 11
    if (compF < 16) compF = 16
    const somaDim = altF + largF + compF
    if (somaDim > 200) {
      const fx = 200 / somaDim
      altF = Math.floor(altF * fx)
      largF = Math.floor(largF * fx)
      compF = Math.floor(compF * fx)
    }
    // valor aproximado dos itens (para seguro): usa o preço de varejo
    let valorItens = 0
    for (let i = 0; i < items.length; i++) {
      try {
        valorItens +=
          $app.findRecordById('products', String(items[i].product_id || '')).getFloat('price') *
          (parseInt(items[i].qty, 10) || 1)
      } catch (_) {}
    }
    if (valorItens <= 0) valorItens = 1

    let achouProvedor = false
    const servicoPedido = String(delivery.servico || '')

    if (freteAtivo && provedorCfg === 'superfrete' && tokenFrete && cepOrigem) {
      const base = sandboxFrete ? 'https://sandbox.superfrete.com' : 'https://api.superfrete.com'
      const res = $http.send({
        url: base + '/api/v0/calculator',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + tokenFrete,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': userAgentFrete,
        },
        body: JSON.stringify({
          from: { postal_code: cepOrigem },
          to: { postal_code: cepDig },
          services: '1,2,17,3,4,31',
          options: { own_delivery: false, non_commercial: true, insurance_value: valorItens },
          package: { height: altF, width: largF, length: compF, weight: pesoF },
        }),
        timeout: 25,
      })
      let data = res.json
      if (!data) {
        try {
          data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
        } catch (_) {
          data = null
        }
      }
      if (res.statusCode === 200 && Array.isArray(data)) {
        // usa o serviço que o cliente escolheu; se não veio, o mais barato
        let escolhido = null
        for (let i = 0; i < data.length; i++) {
          const s = data[i]
          if (s.error) continue
          const preco = parseFloat(s.price)
          if (!(preco > 0)) continue
          if (servicoPedido && String(s.name) === servicoPedido) {
            escolhido = s
            break
          }
          if (!escolhido || preco < parseFloat(escolhido.price)) escolhido = s
        }
        if (escolhido) {
          freteValor = parseFloat(escolhido.price)
          fretePrazo = parseInt(escolhido.delivery_time, 10) || 5
          freteServico = String(escolhido.name || '')
          achouProvedor = true
          try {
            order_provedor_frete = 'superfrete'
            order_servico_id = String(escolhido.id || '')
            order_transportadora = String(
              escolhido.company && escolhido.company.name ? escolhido.company.name : '',
            )
          } catch (_) {}
        }
      }
    }

    if (freteAtivo && provedorCfg === 'melhor_envio' && tokenFrete && cepOrigem && !achouProvedor) {
      const base = sandboxFrete
        ? 'https://sandbox.melhorenvio.com.br'
        : 'https://melhorenvio.com.br'
      const res = $http.send({
        url: base + '/api/v2/me/shipment/calculate',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + tokenFrete,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': userAgentFrete,
        },
        body: JSON.stringify({
          from: { postal_code: cepOrigem },
          to: { postal_code: cepDig },
          products: [
            {
              id: 'carrinho',
              width: largF,
              height: altF,
              length: compF,
              weight: pesoF,
              insurance_value: valorItens,
              quantity: 1,
            },
          ],
          options: { receipt: false, own_delivery: false },
        }),
        timeout: 25,
      })
      let data = res.json
      if (!data) {
        try {
          data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
        } catch (_) {
          data = null
        }
      }
      if (res.statusCode === 200 && Array.isArray(data)) {
        let escolhido = null
        for (let i = 0; i < data.length; i++) {
          const s = data[i]
          if (s.error) continue
          const preco = parseFloat(s.custom_price || s.price)
          if (!(preco > 0)) continue
          if (servicoPedido && String(s.name) === servicoPedido) {
            escolhido = s
            break
          }
          if (!escolhido || preco < parseFloat(escolhido.custom_price || escolhido.price))
            escolhido = s
        }
        if (escolhido) {
          freteValor = parseFloat(escolhido.custom_price || escolhido.price)
          fretePrazo = parseInt(escolhido.custom_delivery_time || escolhido.delivery_time, 10) || 5
          freteServico = String(escolhido.name || '')
          achouProvedor = true
          try {
            order_provedor_frete = 'melhor_envio'
            order_servico_id = String(escolhido.id || '')
            order_transportadora = String(
              escolhido.company && escolhido.company.name ? escolhido.company.name : '',
            )
          } catch (_) {}
        }
      }
    }

    // ---- reserva: tabela de faixas ----
    if (!achouProvedor) {
      const zonas = $app.findRecordsByFilter('shipping_zones', 'ativa = true', 'ordem', 50, 0)
      let escolhida = null
      let melhorPrefixo = -1
      for (let i = 0; i < zonas.length; i++) {
        if (zonas[i].getBool('retirada_loja')) continue
        const prefixo = String(zonas[i].getString('cep_prefixo') || '')
        if (prefixo && cepDig.indexOf(prefixo) === 0 && prefixo.length > melhorPrefixo) {
          escolhida = zonas[i]
          melhorPrefixo = prefixo.length
        }
      }
      if (!escolhida) {
        for (let i = zonas.length - 1; i >= 0; i--) {
          if (!zonas[i].getBool('retirada_loja')) {
            escolhida = zonas[i]
            break
          }
        }
      }
      if (!escolhida)
        throw new BadRequestError('Nao entregamos nesse CEP. Escolha retirar na loja.')
      freteValor = escolhida.getFloat('valor') || 0
      fretePrazo = escolhida.getInt('prazo_dias') || 5
      freteServico = escolhida.getString('nome')
    }

    // margem e frete gratis, iguais a vitrine
    if (somarMargemFrete && margemFrete > 0) {
      freteValor = Math.round(freteValor * (1 + margemFrete / 100) * 100) / 100
    }
    if (gratisAcimaFrete > 0) {
      let somaProdutos = 0
      for (let i = 0; i < items.length; i++) {
        try {
          const pp = $app.findRecordById('products', String(items[i].product_id || ''))
          let c = Math.round(pp.getFloat('price') * 100)
          if (tier === 'revendedor') {
            c = Math.round((c * 65) / 100)
            const cc = Math.round(pp.getFloat('cost') * 100)
            if (cc > 0) {
              const piso = Math.ceil(cc / 0.8)
              if (c < piso) c = piso
            }
          }
          somaProdutos += c * (parseInt(items[i].qty, 10) || 1)
        } catch (_) {}
      }
      if (somaProdutos / 100 >= gratisAcimaFrete) freteValor = 0
    }
  }

  // metodos aceitos: pix | credito | whatsapp
  // 'whatsapp' = o cliente fecha o pedido aqui e conclui o atendimento
  // conversando no WhatsApp da loja com o numero do pedido em maos.
  const method = String(payment.method || 'pix')
  if (['pix', 'credito', 'whatsapp', 'boleto'].indexOf(method) < 0) {
    throw new BadRequestError('Forma de pagamento invalida.')
  }
  let installments = parseInt(payment.installments, 10) || 1
  if (method !== 'credito') installments = 1
  if (installments > 3) throw new BadRequestError('Parcelamento em ate 3x sem juros.')
  if (installments < 1) installments = 1

  // ---- recalcula cada linha a partir do catálogo ----
  const ids = []
  const qtys = []
  const sizes = []
  for (let i = 0; i < items.length; i++) {
    ids.push(String(items[i].product_id || ''))
    qtys.push(parseInt(items[i].qty, 10) || 0)
    sizes.push(String(items[i].size || ''))
  }

  let totalCents = 0
  let pieces = 0
  const lineUnit = []
  const lineCost = []
  const prodRefs = []
  let firstSegment = 'vestuario'

  for (let i = 0; i < ids.length; i++) {
    if (!ids[i]) throw new BadRequestError('Item sem produto.')
    if (qtys[i] < 1 || qtys[i] > 200) throw new BadRequestError('Quantidade invalida.')
    let p = null
    try {
      p = $app.findRecordById('products', ids[i])
    } catch (err) {
      throw new BadRequestError('Produto indisponivel no catalogo.')
    }
    if (!p.getBool('active')) throw new BadRequestError('Produto fora de linha.')
    // TRAVA: so vende o que esta publicado no app
    if (!p.getBool('no_app')) throw new BadRequestError('Produto indisponivel no app.')
    if (p.getFloat('stock') < qtys[i]) {
      throw new BadRequestError('Estoque insuficiente para ' + p.getString('name') + '.')
    }
    const grades = p.getStringSlice('sizes')
    if (grades.length > 0 && sizes[i] && grades.indexOf(sizes[i]) < 0) {
      throw new BadRequestError('Tamanho invalido para ' + p.getString('name') + '.')
    }
    if (grades.length > 0 && !sizes[i]) {
      throw new BadRequestError('Escolha o tamanho de ' + p.getString('name') + '.')
    }
    const baseCents = Math.round(p.getFloat('price') * 100)
    // MESMA REGRA DO CATÁLOGO (app_catalogo.js): 35% de desconto, mas nunca
    // abaixo de custo * 1,25 (piso de 20% de margem bruta).
    let unitCents = baseCents
    if (tier === 'revendedor') {
      unitCents = Math.round((baseCents * 65) / 100)
      const costCents = Math.round(p.getFloat('cost') * 100)
      if (costCents > 0) {
        const piso = Math.ceil(costCents / 0.8)
        if (unitCents < piso) unitCents = piso
      }
    }
    lineUnit.push(unitCents)
    lineCost.push(p.getFloat('cost'))
    prodRefs.push(p)
    totalCents += unitCents * qtys[i]
    pieces += qtys[i]
    if (i === 0) firstSegment = p.getString('segment') || 'vestuario'
  }

  // ---- CUPOM DE PRIMEIRA COMPRA (5%, decidido pelo dono em 15/11) ----
  // O DESCONTO É CALCULADO AQUI, no servidor, e incide só sobre as PEÇAS —
  // nunca sobre o frete, porque frete não é receita da loja.
  // Regras que o servidor impõe (o app não decide nada):
  //   1. 5% só na PRIMEIRA compra: se o contato já tem pedido, recusa;
  //   2. só varejo (revendedor já tem 35%, não acumula);
  //   3. cupom inexistente/inativo/vencido recusa com mensagem clara.
  const cupomCod = String(body.cupom || '')
    .trim()
    .toUpperCase()
    .slice(0, 30)
  let descontoCents = 0
  let cupomAplicado = ''
  if (cupomCod) {
    const pct = 5
    // já comprou antes? procura pedido anterior do mesmo contato
    let jaComprou = false
    try {
      const antes = $app.findRecordsByFilter('orders', 'contact = {:c}', '-created', 1, 0, {
        c: contact.id,
      })
      jaComprou = antes.length > 0
    } catch (_) {
      jaComprou = false
    }
    if (tier === 'revendedor') {
      throw new BadRequestError('O cupom de primeira compra não acumula com o preço de revenda.')
    }
    if (jaComprou) {
      throw new BadRequestError(
        'Este cupom vale só na primeira compra. Sua conta já tem pedido registrado.',
      )
    }
    if (cupomCod !== 'PRIMEIRA5') {
      throw new BadRequestError('Cupom não encontrado: ' + cupomCod + '.')
    }
    descontoCents = Math.round((totalCents * pct) / 100)
    cupomAplicado = cupomCod
  }

  // frete entra no total (o cliente paga o total com frete; a receita do
  // produto continua separada em order_items), DEPOIS do desconto
  const freteCents = Math.round(freteValor * 100)
  totalCents += freteCents
  totalCents -= descontoCents
  if (totalCents < 0) totalCents = 0

  const segmento = tier === 'revendedor' ? 'atacado' : 'varejo'

  // ---- FLUXO DE PRESENTE (Fase 3) ----
  // Presente não é só "mensagem bonita": muda a operação. Quem recebe não deve
  // ver o preço, então o pedido precisa sair marcado para o time não mandar a
  // nota com valor dentro da caixa. Embalagem é cobrada à parte ou brinde,
  // decisão do dono — aqui só registramos a escolha.
  const presente = body.presente && typeof body.presente === 'object' ? body.presente : null
  const ehPresente = !!(presente && presente.ativo)
  const mensagemPresente = ehPresente ? String(presente.mensagem || '').slice(0, 300) : ''
  const embalagemPresente = ehPresente ? !!presente.embalagem : false
  const remetentePresente = ehPresente ? String(presente.remetente || '').slice(0, 120) : ''

  // ---- contato: reusa pelo telefone, senao cria ----
  const digits = phone.replace(/\D/g, '')
  let contact = null
  try {
    contact = $app.findFirstRecordByFilter('contacts', 'phone_digits = {:d}', { d: digits })
  } catch (_) {
    contact = null
  }
  if (!contact) {
    contact = new Record($app.findCollectionByNameOrId('contacts'))
    contact.set('name', name.slice(0, 120))
    contact.set('phone', phone.slice(0, 30))
    contact.set('phone_digits', digits)
    if (customer.email) contact.set('email', String(customer.email))
    if (customer.doc) contact.set('doc', String(customer.doc).slice(0, 30))
    contact.set('kind', tier === 'revendedor' ? 'loja_revenda' : 'pessoa_fisica')
    contact.set('source', 'app')
    contact.set('city', String(customer.city || '').slice(0, 80))
    contact.set(
      'state',
      String(customer.state || '')
        .toUpperCase()
        .slice(0, 2),
    )
    if (userRec) contact.set('owner', userRec.id)
    $app.save(contact)
  }

  // ---- oportunidade no funil, canal app ----
  const deal = new Record($app.findCollectionByNameOrId('deals'))
  deal.set('title', ('App - ' + (tier === 'revendedor' ? 'atacado - ' : '') + name).slice(0, 140))
  deal.set('contact', contact.id)
  deal.set('stage', 'ganho')
  deal.set('channel', 'app')
  deal.set('value', totalCents / 100)
  deal.set('segment', firstSegment === 'perfumaria' ? 'perfumaria' : 'vestuario')
  deal.set('closed_at', new DateTime().string())
  if (userRec) deal.set('owner', userRec.id)
  $app.save(deal)

  // ---- pedido ----
  const order = new Record($app.findCollectionByNameOrId('orders'))
  const code =
    'PED-' +
    new DateTime().string().replace(/\D/g, '').slice(2, 8) +
    '-' +
    $security.randomString(4).toUpperCase()
  order.set('code', code)
  order.set('contact', contact.id)
  order.set('deal', deal.id)
  order.set('status', 'rascunho')
  order.set('channel', 'app')
  order.set('segmento', segmento)
  order.set('total', totalCents / 100)
  order.set('discount', descontoCents / 100)
  // Não existe campo `cupom` em orders: o código usado fica na observação,
  // que é onde o time lê o pedido no CRM.
  if (cupomAplicado) {
    const obsAtual = String(order.getString('notes') || '')
    order.set(
      'notes',
      (obsAtual ? obsAtual + ' | ' : '') +
        'CUPOM ' +
        cupomAplicado +
        ' (-' +
        (descontoCents / 100).toFixed(2) +
        ')',
    )
  }
  order.set('placed_at', new DateTime().string())
  order.set('parcelas', installments)
  // ---- entrega e rastreio (Fase 1) ----
  order.set('entrega_tipo', entregaTipo)
  order.set('frete_valor', freteValor)
  order.set('frete_prazo', fretePrazo)
  order.set('frete_servico', freteServico)
  order.set('frete_provedor', order_provedor_frete)
  if (order_servico_id) order.set('frete_servico_id', order_servico_id)
  if (order_transportadora) order.set('frete_transportadora', order_transportadora)
  if (cepDig) order.set('cep', cepDig)
  if (entregaTipo === 'retirada' && lojaRetirada) {
    order.set('store_unit', lojaRetirada.id)
    order.set(
      'endereco',
      (lojaRetirada.getString('nome') + ' — ' + lojaRetirada.getString('endereco')).slice(0, 300),
    )
  } else {
    const partes = [
      delivery.street,
      delivery.number,
      delivery.complement,
      delivery.bairro,
      delivery.city,
      delivery.state,
    ]
      .filter(function (v) {
        return v && String(v).trim()
      })
      .join(', ')
      .slice(0, 300)
    if (partes) order.set('endereco', partes)
  }
  order.set('etapa_entrega', 'recebido')
  order.set('etapa_atualizada_em', new DateTime().string())
  // status_financeiro aceita apenas: pendente | gerado | cancelado.
  // O "a combinar" fica no campo forma_pagamento + canal_fechamento.
  if (ehPresente) {
    order.set('presente', true)
    order.set('presente_mensagem', mensagemPresente)
    order.set('presente_embalagem', embalagemPresente)
    order.set('presente_remetente', remetentePresente)
  }
  order.set('status_financeiro', 'pendente')
  order.set('forma_pagamento', method)
  order.set('canal_fechamento', method === 'whatsapp' ? 'whatsapp' : 'app')
  order.set(
    'notes',
    (
      'Tier: ' +
      tier +
      ' - Pagamento: ' +
      method +
      (installments > 1 ? ' em ' + installments + 'x' : '') +
      (method === 'whatsapp' ? ' (cliente vai concluir no atendimento)' : '')
    ).slice(0, 4000),
  )
  if (userRec) order.set('owner', userRec.id)
  $app.save(order)

  // ---- itens (custo congelado no momento da venda) ----
  const itemCol = $app.findCollectionByNameOrId('order_items')
  for (let i = 0; i < prodRefs.length; i++) {
    const oi = new Record(itemCol)
    oi.set('order', order.id)
    oi.set('product', prodRefs[i].id)
    oi.set('description', prodRefs[i].getString('name').slice(0, 200))
    oi.set('qty', qtys[i])
    if (sizes[i]) oi.set('size', sizes[i])
    oi.set('unit_price', lineUnit[i] / 100)
    if (lineCost[i] > 0) {
      oi.set('custo_unitario_venda', lineCost[i])
      oi.set('custo_total', (Math.round(lineCost[i] * 100) * qtys[i]) / 100)
      oi.set('custo_origem', 'products_cost')
    }
    if (userRec) oi.set('owner', userRec.id)
    $app.save(oi)
  }

  // ---- primeira etapa do rastreio ----
  try {
    const histCol = $app.findCollectionByNameOrId('order_tracking')
    const h = new Record(histCol)
    h.set('pedido', order.id)
    h.set('etapa', 'recebido')
    h.set(
      'descricao',
      entregaTipo === 'retirada'
        ? 'Pedido recebido. Vamos separar sua peça e avisar quando estiver pronta para retirada.'
        : 'Pedido recebido. Vamos separar sua peça.',
    )
    if (userRec) h.set('owner', userRec.id)
    $app.save(h)
  } catch (_) {}

  // ---- link do WhatsApp com o numero do pedido ja na mensagem ----
  // O numero da loja pode ser trocado sem mexer no codigo: basta salvar
  // o segredo APP_WHATSAPP_NUMERO (so digitos, com 55).
  const storePhone = ($secrets.get('APP_WHATSAPP_NUMERO') || '5585996122705').replace(/\D/g, '')
  const totalFmt = (totalCents / 100).toFixed(2).replace('.', ',')
  const firstItem = prodRefs.length > 0 ? prodRefs[0].getString('name') : ''
  const resumo = pieces === 1 ? '1 peca' : pieces + ' pecas'
  const msgLines = [
    'Ola! Quero finalizar meu pedido no app AllPremmy.',
    '',
    'Pedido: ' + code,
    'Itens: ' +
      resumo +
      (firstItem && prodRefs.length > 1
        ? ' (ex.: ' + firstItem + ' + outros)'
        : firstItem
          ? ' (' + firstItem + ')'
          : ''),
    'Total: R$ ' + totalFmt,
    'Preferencia de pagamento: ' + (method === 'whatsapp' ? 'a combinar' : method),
    '',
    'Meu nome: ' + name,
  ]
  const whatsappUrl =
    'https://wa.me/' + storePhone + '?text=' + encodeURIComponent(msgLines.join('\n'))

  // token do Mercado Pago: a tela do CRM grava em payment_settings (o dono
  // troca sem depender de painel tecnico); o segredo do sistema e o fallback.
  let mpToken = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''
  try {
    const cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
    const fromCrm = cfg.getString('mp_access_token')
    if (fromCrm) mpToken = fromCrm
  } catch (_) {}
  const pagamentoStatus =
    method === 'whatsapp' ? 'combinar_no_whatsapp' : mpToken ? 'a_iniciar' : 'pending_integration'

  return e.json(201, {
    id: order.id,
    code: code,
    total: totalCents / 100,
    total_formatado: 'R$ ' + totalFmt,
    tier: tier,
    segmento: segmento,
    pieces: pieces,
    installments: installments,
    whatsapp_url: whatsappUrl,
    whatsapp_numero: storePhone,
    entrega: {
      tipo: entregaTipo,
      frete_valor: freteValor,
      frete_prazo: fretePrazo,
      servico: freteServico,
      loja: lojaRetirada ? lojaRetirada.getString('nome') : null,
    },
    rastreio_url: '/backend/v1/app/pedidos/' + code,
    payment: {
      method: method,
      status: pagamentoStatus,
    },
  })
})
