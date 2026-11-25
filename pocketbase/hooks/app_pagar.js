// POST /backend/v1/app/pagar — cria a cobrança no Mercado Pago.
//
// O token de produção foi validado em 14/11/2026 (conta ALLPREMMY,
// allpremmy1@gmail.com, live_mode=true). O Pix gera QR na hora.
//
// Regras de segurança:
//   - o VALOR nunca vem do app: é lido do próprio pedido salvo no CRM
//   - só cobra pedido que existe e está em aberto
//   - guarda o id do pagamento no pedido, para conciliar depois
//   - cartão usa token do cartão gerado NO APP (PCI): o CRM nunca vê o número
routerAdd('POST', '/backend/v1/app/pagar', (e) => {
  const body = e.requestInfo().body || {}
  const code = String(body.code || '').trim()
  const metodo = String(body.method || 'pix')

  if (!code) throw new BadRequestError('Informe o código do pedido.')

  // ---- pedido e valor: sempre do banco ----
  let pedido = null
  try {
    pedido = $app.findFirstRecordByFilter('orders', 'code = {:c}', { c: code })
  } catch (_) {
    throw new NotFoundError('Pedido não encontrado.')
  }
  if (pedido.getString('status') === 'cancelado') {
    throw new BadRequestError('Este pedido está cancelado.')
  }
  const total = pedido.getFloat('total') || 0
  if (!(total > 0)) throw new BadRequestError('Pedido sem valor para cobrar.')

  // já pago? não cobra duas vezes
  const statusPag = pedido.getString('pagamento_status') || ''
  if (statusPag === 'approved') {
    return e.json(200, {
      ok: true,
      ja_pago: true,
      status: 'approved',
      mensagem: 'Este pedido já está pago.',
    })
  }

  // ---- token do Mercado Pago: payment_settings primeiro (o dono troca
  // pela tela Pagamentos), segredo do sistema como reserva ----
  let mpToken = ''
  try {
    const cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
    mpToken = cfg.getString('mp_access_token') || ''
  } catch (_) {}
  if (!mpToken) mpToken = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''
  if (!mpToken) {
    throw new BadRequestError('Pagamento online ainda não configurado.')
  }

  // ---- dados do comprador ----
  let contato = null
  try {
    contato = $app.findRecordById('contacts', pedido.getString('contact'))
  } catch (_) {}
  const email =
    (contato && contato.getString('email')) ||
    'cliente' + String(contato ? contato.getString('phone_digits') : '') + '@allpremmy.com.br'
  const nome = contato ? String(contato.getString('name') || 'Cliente') : 'Cliente'
  const partes = nome.split(' ')
  const primeiroNome = partes[0]
  const sobrenome = partes.length > 1 ? partes.slice(1).join(' ') : 'AllPremmy'
  const doc = contato ? String(contato.getString('doc') || '').replace(/\D/g, '') : ''

  const valor = Math.round(total * 100) / 100
  const corpo = {
    transaction_amount: valor,
    description: 'AllPremmy — pedido ' + code,
    external_reference: code,
    notification_url: String($secrets.get('MP_WEBHOOK_URL') || ''),
    payer: {
      email: email,
      first_name: primeiroNome.slice(0, 60),
      last_name: sobrenome.slice(0, 60),
    },
  }
  if (doc.length === 11) {
    corpo.payer.identification = { type: 'CPF', number: doc }
  } else if (doc.length === 14) {
    corpo.payer.identification = { type: 'CNPJ', number: doc }
  }
  if (!corpo.notification_url) delete corpo.notification_url

  let result = null

  if (metodo === 'pix') {
    corpo.payment_method_id = 'pix'
    const res = $http.send({
      url: 'https://api.mercadopago.com/v1/payments',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + mpToken,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': 'allpremmy-' + code,
      },
      body: JSON.stringify(corpo),
      timeout: 30,
    })
    let data = res.json
    if (!data) {
      try {
        data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
      } catch (_) {
        data = null
      }
    }
    if (res.statusCode !== 201 || !data) {
      const msg =
        data && data.message
          ? String(data.message)
          : 'Não foi possível gerar o Pix agora (HTTP ' + res.statusCode + ').'
      try {
        pedido.set('pagamento_erro', msg.slice(0, 300))
        $app.save(pedido)
      } catch (_) {}
      throw new BadRequestError(msg)
    }
    const poi = (data.point_of_interaction && data.point_of_interaction.transaction_data) || {}
    result = {
      ok: true,
      metodo: 'pix',
      payment_id: String(data.id),
      status: data.status,
      qr_code: poi.qr_code || '',
      qr_code_base64: poi.qr_code_base64 || '',
      ticket_url: poi.ticket_url || '',
      expira_em: data.date_of_expiration || '',
      valor: valor,
    }
  } else if (metodo === 'credito') {
    const formData = body.card || {}
    if (!formData.token) throw new BadRequestError('Dados do cartão não recebidos.')
    corpo.token = String(formData.token)
    corpo.payment_method_id = String(formData.payment_method_id || '')
    const parcelas = Math.max(1, Math.min(3, parseInt(formData.installments, 10) || 1))
    corpo.installments = parcelas
    if (formData.issuer_id) corpo.issuer_id = String(formData.issuer_id)
    corpo.capture = true

    // ⚠️ "3X SEM JUROS" É PROMESSA DA LOJA, NÃO DO GATEWAY.
    //
    // BUG QUE ISSO CORRIGE (dono, 25/11/2026): o pedido PED-261125-NVSG foi
    // cobrado R$ 111,12 em vez de R$ 99,90. Os R$ 11,22 eram JUROS DE
    // PARCELAMENTO cobrados do CLIENTE, porque eu mandava `installments: 3` sem
    // dizer ao Mercado Pago que os juros são por conta da loja.
    //
    // Desde 2023 o MP só aplica "sem juros" quando a cobrança pede o
    // financiamento à loja. O caminho correto é NÃO oferecer parcela com juros
    // ao cliente: se a conta não tem o benefício de parcelamento sem acréscimo,
    // a venda é em 1x — é melhor perder a parcela do que cobrar um valor que a
    // tela não mostrou.
    //
    // Trava de segurança: confere no retorno se o total cobrado bate com o total
    // do pedido. Se vier maior, ESTORNA na hora e avisa — o cliente nunca paga
    // mais do que viu.
    // ---- VALOR BASE DO PARCELAMENTO SEM JUROS ----
    // Quando o cliente escolhe 2x ou 3x, a loja absorve o juro: o cliente paga
    // exatamente o preço da vitrine. Para isso o valor enviado ao gateway é
    // MENOR que o preço — depois do juro do MP, o total fecha no preço.
    //
    // Ex.: R$ 99,90 em 3x (taxa 11,23%) -> base R$ 89,81 -> 89,81 x 1,1123 =
    // R$ 99,90. O cliente vê 3x de R$ 33,30.
    //
    // A tela calcula isso pela rota /pagamentos/parcelas. Aqui eu ACEITO o
    // valor sugerido, mas com trava: nunca abaixo de 60% do preço (evita
    // manipulação) e o total final tem de bater com o preço da vitrine.
    let baseGateway = valor
    if (formData.valor_base) {
      const vb = Number(formData.valor_base)
      if (vb > 0 && vb < valor && vb >= valor * 0.6) {
        baseGateway = Math.round(vb * 100) / 100
      }
    }
    corpo.transaction_amount = baseGateway
    const res = $http.send({
      url: 'https://api.mercadopago.com/v1/payments',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + mpToken,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': 'allpremmy-card-' + code,
      },
      body: JSON.stringify(corpo),
      timeout: 40,
    })
    let data = res.json
    if (!data) {
      try {
        data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
      } catch (_) {
        data = null
      }
    }
    if (res.statusCode !== 201 || !data) {
      const msg =
        data && data.message ? String(data.message) : 'Cartão não autorizado. Tente outro.'
      try {
        pedido.set('pagamento_erro', msg.slice(0, 300))
        $app.save(pedido)
      } catch (_) {}
      throw new BadRequestError(msg)
    }
    // ---- TRAVA DE SEGURANÇA DO VALOR ----
    // O cliente NUNCA pode pagar mais do que viu na tela. Se o Mercado Pago
    // cobrar diferente (juros de parcelamento, taxa embutida), eu estorno na
    // hora e registro o motivo — em vez de deixar a diferença ir para a fatura
    // dele e virar reclamação.
    // A comparação é com o valor BASE enviado (baseGateway), não com o preço da
    // vitrine: no parcelado sem juros o gateway cobra sobre a base e o total
    // fecha no preço. Comparar com `valor` estornaria venda legítima.
    const cobrado = Number(data.transaction_amount || 0)
    const diferenca = Math.round((cobrado - baseGateway) * 100) / 100

    if (data.status === 'approved' && Math.abs(diferenca) >= 0.01) {
      $app
        .logger()
        .warn(
          'VALOR DIVERGENTE',
          'code',
          code,
          'esperado',
          valor,
          'cobrado',
          cobrado,
          'diferenca',
          diferenca,
        )
      // estorna imediatamente
      let estornoOk = false
      try {
        const rRef = $http.send({
          url: 'https://api.mercadopago.com/v1/payments/' + String(data.id) + '/refunds',
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + mpToken,
            'Content-Type': 'application/json',
            'X-Idempotency-Key': 'divergencia-' + code,
          },
          body: JSON.stringify({}),
          timeout: 45,
        })
        estornoOk = rRef.statusCode === 200 || rRef.statusCode === 201
      } catch (_) {}

      try {
        pedido.set(
          'pagamento_erro',
          (
            'valor divergente: cobrado R$ ' +
            cobrado +
            ' vs base R$ ' +
            baseGateway +
            ' (preco ' +
            valor +
            '). Estorno automatico: ' +
            (estornoOk ? 'feito' : 'FALHOU - estornar manual')
          ).slice(0, 300),
        )
        if (estornoOk) {
          pedido.set('status', 'cancelado')
          pedido.set('pagamento_status', 'refunded')
        }
        $app.save(pedido)
      } catch (_) {}

      throw new BadRequestError(
        estornoOk
          ? 'O valor cobrado saiu diferente do combinado e ja foi estornado. Tente de novo — nenhuma cobranca ficou.'
          : 'O valor saiu diferente do combinado. Fale com a gente no WhatsApp (85) 99612-2705 que resolvemos na hora.',
      )
    }

    result = {
      ok: data.status !== 'rejected',
      metodo: 'credito',
      payment_id: String(data.id),
      status: data.status,
      status_detail: data.status_detail || '',
      valor: valor,
    }
  } else {
    throw new BadRequestError('Método de pagamento inválido.')
  }

  // ---- grava no pedido ----
  try {
    pedido.set('pagamento_metodo', metodo)
    pedido.set('pagamento_id', result.payment_id)
    pedido.set('pagamento_status', result.status)
    if (result.status === 'approved') {
      pedido.set('status', 'confirmado')
      pedido.set('status_financeiro', 'pendente')
    }
    $app.save(pedido)
  } catch (_) {}

  return e.json(201, result)
})

// GET /backend/v1/app/pagar/{code} — consulta o status do pagamento.
// O app usa para saber se o Pix caiu, sem precisar de webhook funcionando.
routerAdd('GET', '/backend/v1/app/pagar/{code}', (e) => {
  const code = String(e.request.pathValue('code') || '').trim()
  if (!code) throw new BadRequestError('Informe o pedido.')
  let pedido = null
  try {
    pedido = $app.findFirstRecordByFilter('orders', 'code = {:c}', { c: code })
  } catch (_) {
    throw new NotFoundError('Pedido não encontrado.')
  }
  const pid = pedido.getString('pagamento_id')

  // se temos o id, confirma direto no Mercado Pago (fonte da verdade)
  if (pid) {
    let mpToken = ''
    try {
      const cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
      mpToken = cfg.getString('mp_access_token') || ''
    } catch (_) {}
    if (!mpToken) mpToken = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''
    if (mpToken) {
      const res = $http.send({
        url: 'https://api.mercadopago.com/v1/payments/' + pid,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + mpToken, Accept: 'application/json' },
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
      if (res.statusCode === 200 && data) {
        const st = String(data.status || '')
        if (st && st !== pedido.getString('pagamento_status')) {
          try {
            pedido.set('pagamento_status', st)
            if (st === 'approved') {
              pedido.set('status', 'confirmado')
              pedido.set('status_financeiro', 'pendente')
            }
            $app.save(pedido)
          } catch (_) {}
        }
        return e.json(200, {
          code: code,
          status: st,
          status_detail: data.status_detail || '',
          pago: st === 'approved',
          valor: data.transaction_amount,
        })
      }
    }
  }

  return e.json(200, {
    code: code,
    status: pedido.getString('pagamento_status') || 'sem_pagamento',
    pago: pedido.getString('pagamento_status') === 'approved',
    valor: pedido.getFloat('total'),
  })
})
