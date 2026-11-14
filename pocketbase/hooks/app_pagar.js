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
    corpo.installments = Math.max(1, Math.min(3, parseInt(formData.installments, 10) || 1))
    if (formData.issuer_id) corpo.issuer_id = String(formData.issuer_id)
    corpo.capture = true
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
