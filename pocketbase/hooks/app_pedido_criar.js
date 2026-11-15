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

  if (!items.length) throw new BadRequestError('Sacola vazia.')
  if (items.length > 40) throw new BadRequestError('Pedido com itens demais.')
  if (String(customer.name || '').trim().length < 3) {
    throw new BadRequestError('Informe o nome completo.')
  }
  const phone = String(customer.phone || '').trim()
  const phoneDigits = phone.replace(/\D/g, '')
  if (phoneDigits.length < 10) throw new BadRequestError('Informe um telefone valido.')
  const email = String(customer.email || '').trim()
  if (email.indexOf('@') < 1) throw new BadRequestError('Informe um e-mail valido.')

  const delivery = body.delivery || {}
  const entregaTipo = String(delivery.tipo || 'entrega') === 'retirada' ? 'retirada' : 'entrega'
  const cepDig = String(delivery.cep || '').replace(/\D/g, '')
  const name = String(customer.name || '').trim()

  // ---- frete: SEMPRE recotado no servidor ----
  let freteValor = 0
  let fretePrazo = 0
  let freteServico = ''
  let lojaRetirada = null
  let order_provedor_frete = ''
  let order_transportadora = ''
  let order_servico_id = ''

  // ---- recalcula cada linha a partir do catalogo ----
  const ids = []
  const qtys = []
  const sizes = []
  for (let i = 0; i < items.length; i++) {
    ids.push(String(items[i].product_id || ''))
    qtys.push(parseInt(items[i].qty, 10) || 0)
    sizes.push(String(items[i].size || ''))
  }

  if (entregaTipo === 'retirada') {
    freteServico = 'Retirada na loja'
    const lojaId = String(delivery.store_unit || '').trim()
    if (lojaId) {
      try {
        const l = $app.findRecordById('store_units', lojaId)
        if (l.getBool('ativo')) lojaRetirada = l
      } catch (_) {
        lojaRetirada = null
      }
    }
    if (!lojaRetirada) {
      try {
        const ativas = $app.findRecordsByFilter('store_units', 'ativo = true', 'nome', 1, 0)
        if (ativas.length) lojaRetirada = ativas[0]
      } catch (_) {}
    }
  } else {
    if (cepDig.length !== 8) {
      throw new BadRequestError('Informe um CEP valido para a entrega.')
    }
    // A coleção certa é `shipping_settings` (é a que a tela Frete do CRM usa e
    // a que o endpoint /app/frete lê). Eu tinha escrito `frete_config`, que não
    // existe — o cfg vinha null e todo pedido morria em "Frete indisponivel".
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('shipping_settings', 'id != ""', {})
    } catch (_) {
      cfg = null
    }
    if (!cfg) throw new BadRequestError('Frete indisponivel no momento.')

    let pesoTotal = 0
    let altura = 0
    let largura = 0
    let comprimento = 0
    let valorDeclarado = 0
    for (let i = 0; i < ids.length; i++) {
      if (!ids[i]) continue
      let pi = null
      try {
        pi = $app.findRecordById('products', ids[i])
      } catch (_) {
        continue
      }
      // NOMES CERTOS dos campos do catálogo (o importador do Tiny grava em
      // português). Eu tinha usado weight_kg/height_cm — campo inexistente faz
      // getFloat estourar e derrubava a rota inteira com 500.
      let peso = pi.getFloat('peso_kg')
      if (!peso || peso <= 0) peso = 0.3
      pesoTotal += peso * qtys[i]
      const ah = pi.getFloat('altura_cm') || 0
      const la = pi.getFloat('largura_cm') || 0
      const co = pi.getFloat('comprimento_cm') || 0
      if (ah > altura) altura = ah
      if (la > largura) largura = la
      if (co > comprimento) comprimento = co
      valorDeclarado += (pi.getFloat('price') || 0) * qtys[i]
    }
    if (pesoTotal <= 0) pesoTotal = 0.3
    if (altura <= 0) altura = 8
    if (largura <= 0) largura = 17
    if (comprimento <= 0) comprimento = 28

    // O valor gravado na tela é 'melhor_envio' (com underscore). Comparar com
    // 'melhorenvio' nunca casava e o pedido caía em "não foi possível calcular".
    const provedorBruto = String(cfg.getString('provedor') || 'superfrete')
      .trim()
      .toLowerCase()
    const provedor =
      provedorBruto === 'melhor_envio' || provedorBruto === 'melhorenvio'
        ? 'melhorenvio'
        : provedorBruto
    const token = String(cfg.getString('token') || '')
    if (!token) throw new BadRequestError('Frete indisponivel no momento.')
    order_provedor_frete = provedor

    let cotacao = null
    if (provedor === 'superfrete') {
      const resp = $http.send({
        url: 'https://api.superfrete.com/api/v0/calculator',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'AllPremmy-App/1.0 (contato@allpremmy.com.br)',
        },
        body: JSON.stringify({
          from: { postal_code: String(cfg.getString('cep_origem') || '') },
          to: { postal_code: cepDig },
          package: {
            height: Math.ceil(altura),
            width: Math.ceil(largura),
            length: Math.ceil(comprimento),
            weight: Math.max(0.1, Math.round(pesoTotal * 1000) / 1000),
          },
          options: { own_delivery: false, receipt: false, insurance_value: valorDeclarado },
          services: '1,2,17',
        }),
        timeout: 25,
      })
      if (resp.statusCode >= 200 && resp.statusCode < 300 && resp.json) {
        const lista = resp.json
        if (Array.isArray(lista) && lista.length) {
          let melhor = null
          for (let k = 0; k < lista.length; k++) {
            const s = lista[k]
            const pr = Number(s.price)
            if (!pr || pr <= 0) continue
            if (s.error) continue
            if (!melhor || pr < Number(melhor.price)) melhor = s
          }
          if (melhor) cotacao = melhor
        }
      }
    } else if (provedor === 'melhorenvio') {
      const resp = $http.send({
        url: 'https://www.melhorenvio.com.br/api/v2/me/shipment/calculate',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'AllPremmy-App/1.0 (contato@allpremmy.com.br)',
        },
        body: JSON.stringify({
          from: { postal_code: String(cfg.getString('cep_origem') || '') },
          to: { postal_code: cepDig },
          package: {
            height: Math.ceil(altura),
            width: Math.ceil(largura),
            length: Math.ceil(comprimento),
            weight: Math.max(0.1, Math.round(pesoTotal * 1000) / 1000),
          },
          options: { receipt: false, own_delivery: false, insurance_value: valorDeclarado },
          services: '1,2',
        }),
        timeout: 25,
      })
      if (resp.statusCode >= 200 && resp.statusCode < 300 && resp.json) {
        const lista = resp.json
        if (Array.isArray(lista) && lista.length) {
          let melhor = null
          for (let k = 0; k < lista.length; k++) {
            const s = lista[k]
            const pr = Number(s.custom_price || s.price)
            if (!pr || pr <= 0) continue
            if (s.error) continue
            if (!melhor || pr < Number(melhor.custom_price || melhor.price)) melhor = s
          }
          if (melhor) cotacao = melhor
        }
      }
    }

    if (!cotacao) {
      throw new BadRequestError('Nao foi possivel calcular o frete para este CEP.')
    }
    freteValor = Number(cotacao.custom_price || cotacao.price || 0)
    fretePrazo = parseInt(cotacao.custom_delivery_time || cotacao.delivery_time, 10) || 0
    freteServico = String(cotacao.name || cotacao.service || 'Entrega')
    order_transportadora = String(cotacao.company || cotacao.company_name || '')
    order_servico_id = String(cotacao.id || '')
  }

  const method = String(payment.method || 'pix')
  if (['pix', 'credito', 'whatsapp', 'boleto'].indexOf(method) < 0) {
    throw new BadRequestError('Forma de pagamento invalida.')
  }
  let installments = parseInt(payment.installments, 10) || 1
  if (method !== 'credito') installments = 1
  if (installments > 3) throw new BadRequestError('Parcelamento em ate 3x sem juros.')
  if (installments < 1) installments = 1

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
    // MESMA REGRA DO CATALOGO (app_catalogo.js): 35% de desconto, mas nunca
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

  // ---- COMBO "3 POR R$ 100" (decidido pelo dono em 15/11) ----
  // A cada 3 peças PROMOCIONAIS no pedido, o conjunto custa R$ 100,00.
  // Quais peças entram vem de `products.combo_grupo` ('c3_100' = camiseta fio
  // 40.1 e short tactel); grupo vazio = preço de tabela.
  // POR QUE NO PRODUTO E NÃO NA CAMPANHA: o desconto tem de sobreviver ao fim
  // da campanha. Marcado no produto, o preço certo continua valendo mesmo que o
  // banner saia do ar; marcado na campanha, alguém esquece e a loja passa a
  // cobrar cheio de uma oferta que anunciou.
  // Combo é do VAREJO: revendedor já tem 35% e não acumula.
  const COMBO_QTD = 3
  const COMBO_CENTS = 10000
  let comboPecas = 0
  let comboCheioCents = 0
  for (let i = 0; i < ids.length; i++) {
    if (prodRefs[i].getString('combo_grupo') === 'c3_100') {
      comboPecas += qtys[i]
      comboCheioCents += lineUnit[i] * qtys[i]
    }
  }
  let comboDescontoCents = 0
  let comboConjuntos = 0
  if (tier !== 'revendedor' && comboPecas >= COMBO_QTD) {
    comboConjuntos = Math.floor(comboPecas / COMBO_QTD)
    // só aplica se o combo for MAIS BARATO que a soma dos preços cheios —
    // senão a "promoção" ficaria mais cara que a tabela
    const cheioConjuntos = Math.round((comboCheioCents / comboPecas) * comboConjuntos * COMBO_QTD)
    const promoConjuntos = comboConjuntos * COMBO_CENTS
    if (promoConjuntos < cheioConjuntos) {
      comboDescontoCents = cheioConjuntos - promoConjuntos
    } else {
      comboConjuntos = 0
    }
  }
  let descontoCents = comboDescontoCents
  let cupomAplicado = ''

  // ---- CUPOM DE PRIMEIRA COMPRA (5%, decidido pelo dono em 15/11) ----
  // Calculado no SERVIDOR e só sobre as PEÇAS, nunca sobre o frete.
  // Regras: só primeira compra; só varejo (revendedor já tem 35%).
  const cupomCod = String(body.cupom || '')
    .trim()
    .toUpperCase()
    .slice(0, 30)
  if (cupomCod) {
    const pct = 5
    // Já comprou antes? OLHA PELO TELEFONE: o contato só é criado mais abaixo e
    // usar `contact.id` aqui estourava ReferenceError dentro do try, então o
    // "já comprou" sempre dava falso — o cupom podia ser reusado.
    let jaComprou = false
    try {
      const dig = String(customer.phone || '').replace(/\D/g, '')
      if (dig) {
        const c = $app.findFirstRecordByFilter('contacts', 'phone_digits = {:d}', { d: dig })
        if (c) {
          const antes = $app.findRecordsByFilter('orders', 'contact = {:c}', '-created', 1, 0, {
            c: c.id,
          })
          jaComprou = antes.length > 0
        }
      }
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
    // 5% sobre as PEÇAS já com o combo aplicado — senão o cliente receberia 5%
    // sobre um preço que não vai pagar.
    const baseCupomCents = totalCents - comboDescontoCents
    descontoCents += Math.round((baseCupomCents * pct) / 100)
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
    try {
      $app.save(contact)
    } catch (err) {
      throw new BadRequestError('Nao foi possivel registrar seu contato.')
    }
  }

  // ---- codigo do pedido: PED-AAMMDD-XXXX ----
  const agora = new Date()
  const dia =
    String(agora.getFullYear()).slice(2) +
    String(agora.getMonth() + 1).padStart(2, '0') +
    String(agora.getDate()).padStart(2, '0')
  let code = ''
  for (let t = 0; t < 6; t++) {
    const sufixo = $security.randomStringWithAlphabet(4, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789')
    const tentativa = 'PED-' + dia + '-' + sufixo
    let existe = false
    try {
      $app.findFirstRecordByData('orders', 'code', tentativa)
      existe = true
    } catch (_) {
      existe = false
    }
    if (!existe) {
      code = tentativa
      break
    }
  }
  if (!code) {
    code =
      'PED-' + dia + '-' + $security.randomStringWithAlphabet(6, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789')
  }

  const order = new Record($app.findCollectionByNameOrId('orders'))
  order.set('code', code)
  order.set('contact', contact.id)
  order.set('channel', 'app')
  order.set('stage', 'ganho')
  order.set('status', 'pendente')
  order.set('segmento', segmento)
  if (userRec) order.set('owner', userRec.id)
  order.set('value', totalCents / 100)
  order.set('total', totalCents / 100)
  order.set('discount', descontoCents / 100)
  order.set('pagamento', method)
  if (comboConjuntos > 0 || cupomAplicado) {
    const partesObs = []
    if (comboConjuntos > 0) {
      partesObs.push(
        'COMBO 3x R$100 (' +
          comboConjuntos +
          ' conjunto(s), ' +
          comboPecas +
          ' pecas) -' +
          (comboDescontoCents / 100).toFixed(2),
      )
    }
    if (cupomAplicado) {
      partesObs.push(
        'CUPOM ' +
          cupomAplicado +
          ' (-' +
          ((descontoCents - comboDescontoCents) / 100).toFixed(2) +
          ')',
      )
    }
    order.set('notes', partesObs.join(' | '))
  }
  order.set('placed_at', new Date().toISOString())
  order.set('parcelas', installments)

  // ---- entrega e rastreio (Fase 1) ----
  order.set('entrega_tipo', entregaTipo)
  order.set('frete_valor', freteValor)
  order.set('frete_prazo', fretePrazo)
  order.set('frete_servico', freteServico)
  if (order_provedor_frete) order.set('frete_provedor', order_provedor_frete)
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
    if (partes) order.set('endereco', partes.slice(0, 300))
  }
  if (ehPresente) {
    order.set('presente', true)
    order.set('presente_mensagem', mensagemPresente)
    order.set('presente_embalagem', embalagemPresente)
    order.set('presente_remetente', remetentePresente)
  }

  try {
    $app.save(order)
  } catch (err) {
    throw new BadRequestError('Nao foi possivel registrar o pedido.')
  }

  // ---- itens (com custo congelado no momento da venda) ----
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
    try {
      $app.save(oi)
    } catch (_) {}
  }

  // ---- baixa de estoque ----
  for (let i = 0; i < prodRefs.length; i++) {
    try {
      prodRefs[i].set('stock', prodRefs[i].getFloat('stock') - qtys[i])
      $app.save(prodRefs[i])
    } catch (_) {}
  }

  // ---- negocio no funil (contato ja e o cliente) ----
  try {
    const deal = new Record($app.findCollectionByNameOrId('deals'))
    deal.set('title', 'App ' + code + ' — ' + name.slice(0, 50))
    deal.set('contact', contact.id)
    deal.set('stage', 'ganho')
    deal.set('channel', 'app')
    deal.set('value', totalCents / 100)
    deal.set('closed_at', new Date().toISOString())
    if (userRec) deal.set('owner', userRec.id)
    $app.save(deal)
  } catch (_) {}

  // ---- resumo para o WhatsApp ----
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
  ]
  if (comboConjuntos > 0) {
    msgLines.push(
      'Combo 3 por R$100: ' +
        comboConjuntos +
        ' conjunto(s) — economia de R$ ' +
        (comboDescontoCents / 100).toFixed(2).replace('.', ','),
    )
  }
  if (cupomAplicado) {
    msgLines.push(
      'Cupom ' +
        cupomAplicado +
        ': -R$ ' +
        ((descontoCents - comboDescontoCents) / 100).toFixed(2).replace('.', ','),
    )
  }
  msgLines.push('Total: R$ ' + totalFmt)
  msgLines.push('Preferencia de pagamento: ' + (method === 'whatsapp' ? 'a combinar' : method))
  msgLines.push('')
  msgLines.push('Meu nome: ' + name)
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
    desconto: descontoCents / 100,
    combo: { conjuntos: comboConjuntos, pecas: comboPecas, economia: comboDescontoCents / 100 },
    cupom: cupomAplicado,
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
