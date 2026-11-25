// POST /backend/v1/pagamentos/estornar — devolve o dinheiro ao cliente.
//
// PEDIDO DO DONO (25/11/2026): "111,12 em 3x ja cancela essa compra no
// MercadoPago!" — pedido PED-261125-NVSG.
//
// O QUE ACONTECEU: o cartão foi APROVADO (`accredited`) — a integração
// funciona — mas o cliente foi cobrado R$ 111,12 em vez de R$ 99,90. Os
// R$ 11,22 de diferença são JUROS DE PARCELAMENTO que o Mercado Pago cobrou do
// cliente, porque o site oferecia "3x sem juros" mas não dizia ao gateway que
// os juros eram por conta da loja.
//
// REGRA DO DONO: "3x SEM JUROS" é promessa da loja. Então quem paga os juros é
// a AllPremmy, não o cliente. O campo correto no Mercado Pago é
// `installments` + `differential_pricing_id` OU não oferecer parcela acima de
// 1x sem o `processing_mode`. A correção de verdade é na criação da cobrança;
// aqui eu resolvo o caso concreto: estornar.
//
// ESTORNO TOTAL: devolve tudo. O Mercado Pago não permite estorno parcial
// abaixo do valor liberado de forma simples, então estorno o total.
routerAdd('POST', '/backend/v1/pagamentos/estornar', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const code = String(body.code || q.code || '')
    .trim()
    .toUpperCase()
  const motivo = String(body.motivo || 'pedido cancelado pelo lojista').slice(0, 120)
  if (!code) throw new BadRequestError('Informe o code do pedido.')

  let pedido = null
  try {
    pedido = $app.findFirstRecordByFilter('orders', 'code = {:c}', { c: code })
  } catch (_) {
    throw new NotFoundError('Pedido nao encontrado: ' + code)
  }

  const pid = String(pedido.getString('pagamento_id') || '')
  if (!pid) throw new BadRequestError('Este pedido nao tem pagamento registrado para estornar.')

  let mpToken = ''
  try {
    const cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
    mpToken = cfg.getString('mp_access_token') || ''
  } catch (_) {}
  if (!mpToken) mpToken = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''
  if (!mpToken) throw new BadRequestError('Token do Mercado Pago indisponivel.')

  const ler = function (r) {
    let d = r.json
    if (!d && r.body) {
      try {
        d = JSON.parse(
          typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body),
        )
      } catch (_) {
        d = null
      }
    }
    return d
  }

  // ---- 1) confere o estado atual do pagamento ----
  const rGet = $http.send({
    url: 'https://api.mercadopago.com/v1/payments/' + pid,
    method: 'GET',
    headers: { Authorization: 'Bearer ' + mpToken, Accept: 'application/json' },
    timeout: 30,
  })
  const atual = ler(rGet)
  if (rGet.statusCode !== 200 || !atual) {
    throw new BadRequestError('Nao consegui consultar o pagamento no Mercado Pago.')
  }

  const statusAtual = String(atual.status || '')
  const valorPago = Number(atual.transaction_amount || 0)

  if (statusAtual === 'refunded') {
    return e.json(200, {
      ok: true,
      ja_estornado: true,
      code: code,
      payment_id: pid,
      mensagem: 'Este pagamento ja estava estornado.',
    })
  }
  if (statusAtual !== 'approved' && statusAtual !== 'pending') {
    throw new BadRequestError('Nao da para estornar um pagamento com status "' + statusAtual + '".')
  }

  // ---- 2) estorna o total ----
  const rRef = $http.send({
    url: 'https://api.mercadopago.com/v1/payments/' + pid + '/refunds',
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + mpToken,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': 'estorno-' + code,
    },
    body: JSON.stringify({}),
    timeout: 45,
  })
  const ref = ler(rRef)

  if (rRef.statusCode !== 200 && rRef.statusCode !== 201) {
    const msg = ref && ref.message ? String(ref.message) : 'HTTP ' + rRef.statusCode
    try {
      pedido.set('pagamento_erro', ('estorno falhou: ' + msg).slice(0, 300))
      $app.save(pedido)
    } catch (_) {}
    throw new BadRequestError('O Mercado Pago nao aceitou o estorno: ' + msg.slice(0, 120))
  }

  // ---- 3) grava no pedido ----
  try {
    pedido.set('status', 'cancelado')
    pedido.set('pagamento_status', 'refunded')
    pedido.set('pagamento_erro', '')
    $app.save(pedido)
  } catch (_) {}

  $app
    .logger()
    .info('estorno feito', 'code', code, 'pid', pid, 'valor', valorPago, 'motivo', motivo)

  return e.json(200, {
    ok: true,
    code: code,
    payment_id: pid,
    valor_estornado: valorPago,
    status_anterior: statusAtual,
    status_novo: 'refunded',
    refund_id: ref ? String(ref.id || '') : '',
    mensagem:
      'Estorno de R$ ' +
      valorPago.toFixed(2).replace('.', ',') +
      ' enviado. Cartao de credito leva de 1 a 2 faturas para aparecer; o limite e liberado antes.',
    motivo: motivo,
  })
})
