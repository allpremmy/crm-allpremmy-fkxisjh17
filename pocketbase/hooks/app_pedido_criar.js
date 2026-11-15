// Cria pedido no app. Roda sem sessao (compra como convidado).
// REGRA CENTRAL: o preco NUNCA vem do cliente. Cada item e recalculado a partir
// do catalogo; o que o app manda e so product_id + size + qty.
import { DateTime } from 'luxon'

routerAdd(
  'POST',
  '/backend/v1/app/pedidos',
  (e) => {
    const body = e.requestInfo().body || {}
    const customer = body.customer || {}
    const items = body.items || []
    const delivery = body.delivery || {}
    const payment = body.payment || {}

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

    // quem esta comprando? (revendedor paga preco de revenda)
    const auth = e.auth
    let tier = 'varejo'
    let userRec = null
    if (auth && auth.id) {
      try {
        userRec = $app.findRecordById('users', auth.id)
        if (userRec.getBool('tier_approved') && userRec.getString('tier') === 'revendedor') {
          tier = 'revendedor'
        }
      } catch (err) {
        userRec = null
      }
    }

    // ---- entrega: CEP obrigatorio para entrega ----
    const entregaTipo = String(delivery.tipo || 'entrega') === 'retirada' ? 'retirada' : 'entrega'
    const cepDig = String(delivery.cep || '').replace(/\D/g, '')
    if (entregaTipo === 'entrega' && cepDig.length !== 8) {
      throw new BadRequestError('Informe um CEP valido para a entrega.')
    }

    // ---- frete: SEMPRE recotado no servidor ----
    // O app pode exibir o valor que quiser; o que vale e o que o servidor
    // calcula aqui, pelas mesmas regras de peso/medida do catalogo.
    let freteValor = 0
    let fretePrazo = 0
    let freteServico = ''
    let entregaNome = ''
    let order_transportadora = ''
    let order_servico_id = ''
    let order_provedor_frete = ''
    let lojaRetirada = null

    if (entregaTipo === 'retirada') {
      freteValor = 0
      fretePrazo = 0
      freteServico = 'Retirada na loja'
      // loja escolhida (opcional): precisa existir e estar ativa
      const lojaId = String(delivery.store_unit || '').trim()
      if (lojaId) {
        try {
          const l = $app.findRecordById('store_units', lojaId)
          if (l.getBool('ativo')) lojaRetirada = l
        } catch (err) {
          lojaRetirada = null
        }
      }
      if (!lojaRetirada) {
        // sem escolha: usa a primeira loja ativa como retirada padrao
        try {
          const ativas = $app.findRecordsByFilter('store_units', 'ativo = true', 'nome', 1, 0)
          if (ativas.length) lojaRetirada = ativas[0]
        } catch (err) {
          lojaRetirada = null
        }
      }
    } else {
      // cota no provedor configurado
      const cfg = (function () {
        try {
          return $app.findFirstRecordByData('frete_config', 'ativo', true)
        } catch (err) {
          return null
        }
      })()
      if (!cfg) throw new BadRequestError('Frete indisponivel no momento.')

      // peso e medidas reais dos itens
      let pesoTotal = 0
      let altura = 0
      let largura = 0
      let comprimento = 0
      let valorDeclarado = 0
      const volumes = []

      // pre-calcula linhas (o preco do servidor manda)
      const preIds = []
      const preQty = []
      for (let i = 0; i < items.length; i++) {
        preIds.push(String(items[i].product_id || ''))
        preQty.push(parseInt(items[i].qty, 10) || 0)
      }
      for (let i = 0; i < preIds.length; i++) {
        if (!preIds[i]) continue
        let p = null
        try {
          p = $app.findRecordById('products', preIds[i])
        } catch (err) {
          continue
        }
        let peso = p.getFloat('weight_kg')
        if (!peso || peso <= 0) peso = 0.3
        pesoTotal += peso * preQty[i]
        const ah = p.getFloat('height_cm') || 0
        const la = p.getFloat('width_cm') || 0
        const co = p.getFloat('length_cm') || 0
        if (ah > altura) altura = ah
        if (la > largura) largura = la
        if (co > comprimento) comprimento = co
        valorDeclarado += (p.getFloat('price') || 0) * preQty[i]
      }
      if (pesoTotal <= 0) pesoTotal = 0.3
      if (altura <= 0) altura = 8
      if (largura <= 0) largura = 17
      if (comprimento <= 0) comprimento = 28
      volumes.push({
        weight: pesoTotal,
        height: altura,
        width: largura,
        length: comprimento,
      })

      // provedor: SuperFrete ou Melhor Envio (o que estiver configurado)
      const provedor = String(cfg.getString('provedor') || 'superfrete')
      const token = String(cfg.getString('token') || '')
      if (!token) throw new BadRequestError('Frete indisponivel no momento.')
      order_provedor_frete = provedor

      // cotacao
      let cotacao = null
      const servicosPreferidos = ['1', '2'] // PAC e SEDEX no SuperFrete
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
            // escolhe o mais barato com prazo definido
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
      entregaNome = String(cotacao.company || cotacao.company_name || '')
      order_transportadora = entregaNome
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

    // ---- recalcula cada linha a partir do catalogo ----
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

    // ---- CUPOM DE PRIMEIRA COMPRA (5%, decidido pelo dono em 15/11) ----
    // O DESCONTO E CALCULADO AQUI, no servidor, e incide so sobre as PECAS —
    // nunca sobre o frete, porque frete nao e receita da loja.
    // Regras que o servidor impoe (o app nao decide nada):
    //   1. 5% so na PRIMEIRA compra: se o contato ja tem pedido, recusa;
    //   2. so varejo (revendedor ja tem 35%, nao acumula);
    //   3. cupom inexistente/inativo/vencido recusa com mensagem clara.
    // ---- COMBO "3 POR R$ 100" (decidido pelo dono em 15/11) ----
    // Regra: a cada 3 peças PROMOCIONAIS no pedido, o conjunto custa R$ 100,00.
    // Quais peças entram vem de `products.combo_grupo` ('c3_100' = camiseta
    // fio 40.1 e short tactel). Grupo vazio = preco de tabela.
    // Por que marcado no PRODUTO e nao na campanha: o desconto tem de sobreviver
    // ao fim da campanha. Marcado no produto, o preco certo continua valendo
    // mesmo que o banner saia do ar; marcado na campanha, alguem esquece e a
    // loja passa a cobrar cheio de uma oferta que anunciou.
    // Combo e do VAREJO: revendedor ja tem 35% e nao acumula.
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

    const cupomCod = String(body.cupom || '')
      .trim()
      .toUpperCase()
      .slice(0, 30)
    if (cupomCod) {
      const pct = 5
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
        throw new BadRequestError('O cupom de primeira compra nao acumula com o preco de revenda.')
      }
      if (jaComprou) {
        throw new BadRequestError(
          'Este cupom vale so na primeira compra. Sua conta ja tem pedido registrado.',
        )
      }
      if (cupomCod !== 'PRIMEIRA5') {
        throw new BadRequestError('Cupom nao encontrado: ' + cupomCod + '.')
      }
      // 5% sobre o valor das PECAS ja com o combo aplicado — senao o cliente
      // receberia 5% sobre um preco que nao vai pagar.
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
    // Presente nao e so "mensagem bonita": muda a operacao. Quem recebe nao deve
    // ver o preco, entao o pedido precisa sair marcado para o time nao mandar a
    // nota com valor dentro da caixa.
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
      contact.set('name', customer.name.slice(0, 120))
      contact.set('phone', phone.slice(0, 30))
      contact.set('phone_digits', digits)
      if (customer.email) contact.set('email', String(customer.email))
      if (customer.doc) contact.set('doc', String(customer.doc).slice(0, 30))
      contact.set('kind', tier === 'revendedor' ? 'loja_revenda' : 'pessoa_fisica')
      contact.set('source', 'app')
      contact.set('city', String(customer.city || '').slice(0, 80))
      contact.set('stage', 'novo')
      $app.save(contact)
    }

    // ---- codigo do pedido: PED-AAMMDD-XXXX ----
    const now = DateTime.now().setZone('America/Fortaleza')
    const dia = now.toFormat('yyLLdd')
    let code = ''
    for (let t = 0; t < 6; t++) {
      const sufixo = $security.randomStringWithAlphabet(4, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789')
      const tentativa = 'PED-' + dia + '-' + sufixo
      try {
        $app.findFirstRecordByData('orders', 'code', tentativa)
        continue
      } catch (err) {
        code = tentativa
        break
      }
    }
    if (!code)
      code =
        'PED-' +
        dia +
        '-' +
        $security.randomStringWithAlphabet(6, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789')

    const order = new Record($app.findCollectionByNameOrId('orders'))
    order.set('code', code)
    order.set('contact', contact.id)
    order.set('channel', 'app')
    order.set('stage', 'ganho')
    order.set('status', 'pendente')
    order.set('segmento', segmento)
    order.set('owner', userRec ? userRec.id : '')
    if (!userRec) {
      // convidado: sem dono. O PocketBase exige owner em alguns casos; se a
      // colecao exigir, o time classifica depois em /pedidos.
    }
    order.set('value', totalCents / 100)
    order.set('total', totalCents / 100)
    order.set('discount', descontoCents / 100)
    order.set('pagamento', method)
    if (cupomAplicado || comboConjuntos > 0) {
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
        (lojaRetirada.getString('nome') + ' - ' + lojaRetirada.getString('endereco')).slice(0, 300),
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

    $app.save(order)

    // ---- itens ----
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

    // ---- baixa de estoque ----
    for (let i = 0; i < prodRefs.length; i++) {
      try {
        prodRefs[i].set('stock', prodRefs[i].getFloat('stock') - qtys[i])
        $app.save(prodRefs[i])
      } catch (err) {}
    }

    // ---- negocio no funil (contato ja e o cliente) ----
    try {
      const deal = new Record($app.findCollectionByNameOrId('deals'))
      deal.set('title', 'App ' + code + ' - ' + customer.name.slice(0, 50))
      deal.set('contact', contact.id)
      deal.set('stage', 'ganho')
      deal.set('channel', 'app')
      deal.set('value', totalCents / 100)
      deal.set('closed_at', new DateTime().string())
      if (userRec) deal.set('owner', userRec.id)
      $app.save(deal)
    } catch (err) {}

    return e.json(200, {
      code: code,
      order_id: order.id,
      total: totalCents / 100,
      frete: freteValor,
      frete_servico: freteServico,
      frete_prazo: fretePrazo,
      entrega_tipo: entregaTipo,
      pecas: pieces,
      desconto: descontoCents / 100,
      combo: { conjuntos: comboConjuntos, pecas: comboPecas },
      cupom: cupomAplicado,
      segmento: segmento,
      installments: installments,
      whatsapp_numero: '5585996122705',
      whatsapp_url:
        'https://wa.me/5585996122705?text=' +
        encodeURIComponent(
          'Ola! Quero finalizar meu pedido no app AllPremmy.\n\nPedido: ' +
            code +
            '\nTotal: R$ ' +
            (totalCents / 100).toFixed(2).replace('.', ','),
        ),
    })
  },
  $apis.requireRecordAuth('users', ['cliente', 'vendedor', 'admin']),
)
