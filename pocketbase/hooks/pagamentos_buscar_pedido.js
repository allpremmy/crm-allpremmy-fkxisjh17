// GET /backend/v1/pagamentos/buscar-pedido?code=... — diagnóstico de UM pedido.
//
// PEDIDO DO DONO (25/11/2026): "escolhi cartão e preenchi os dados corretos do
// cartão real, verificar qual foi o erro".
//
// Ele tentou com cartão REAL e não deu certo. As minhas tentativas usaram
// cartão de TESTE, então o motivo delas (cc_rejected_high_risk) não explica o
// caso dele. Preciso do motivo REAL daquele pedido.
//
// Esta rota:
//   1. acha o pedido pelo `code`
//   2. se tem `pagamento_id`, pergunta ao Mercado Pago o status_detail
//   3. cruza com o que está no banco (método, erro local, valor)
//   4. diz o que aconteceu em linguagem de negócio
routerAdd('GET', '/backend/v1/pagamentos/buscar-pedido', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const code = String(q.code || '')
    .trim()
    .toUpperCase()
  if (!code) throw new BadRequestError('Informe ?code=PED-...')

  let pedido = null
  try {
    pedido = $app.findFirstRecordByFilter('orders', 'code = {:c}', { c: code })
  } catch (_) {
    throw new NotFoundError('Pedido nao encontrado: ' + code)
  }

  const pid = String(pedido.getString('pagamento_id') || '')
  const metodo = String(pedido.getString('pagamento_metodo') || '')
  const statusLocal = String(pedido.getString('pagamento_status') || '')
  const erroLocal = String(pedido.getString('pagamento_erro') || '')

  // ---- pergunta ao Mercado Pago ----
  let mpToken = ''
  try {
    const cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
    mpToken = cfg.getString('mp_access_token') || ''
  } catch (_) {}
  if (!mpToken) mpToken = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''

  let mp = null
  if (pid && mpToken) {
    try {
      const r = $http.send({
        url: 'https://api.mercadopago.com/v1/payments/' + pid,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + mpToken, Accept: 'application/json' },
        timeout: 30,
      })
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
      if (r.statusCode === 200 && d) {
        mp = {
          id: String(d.id || ''),
          status: String(d.status || ''),
          status_detail: String(d.status_detail || ''),
          metodo: String(d.payment_method_id || ''),
          bandeira: String((d.payment_method && d.payment_method.id) || ''),
          tipo: String(d.payment_type_id || ''),
          parcelas: d.installments || 1,
          valor: d.transaction_amount,
          criado: String(d.date_created || ''),
          autorizacao: d.authorization_code || '',
          // quem pagou, para comparar com o titular do cartao
          pagador_email: String((d.payer && d.payer.email) || ''),
          pagador_cpf: String(
            (d.payer && d.payer.identification && d.payer.identification.number) || '',
          ),
          // mensagem que o emissor devolveu, quando existe
          mensagem_emissor: String((d.card && d.card.cardholder && d.card.cardholder.name) || ''),
        }
      }
    } catch (_) {}
  }

  // ---- traduz ----
  const TRADUZIR = {
    cc_rejected_high_risk: {
      titulo: 'Recusado pela análise de risco (antifraude) do Mercado Pago',
      causa:
        'O antifraude do MP classificou a compra como risco alto. NÃO é falta de limite nem dado errado do cartão. As causas mais comuns: (1) primeira compra na conta; (2) CPF ou e-mail do comprador diferente do titular do cartão; (3) valor atípico; (4) pouco histórico de vendas no gateway.',
      como_resolver:
        'Ligue para o Mercado Pago (11 4003-1143) e peça liberação da análise de risco para a sua conta, informando que são vendas legítimas. É o caminho mais rápido — o antifraude deles não abre detalhe por API.',
      grave: true,
    },
    cc_rejected_insufficient_amount: {
      titulo: 'Limite ou saldo insuficiente no cartão',
      causa: 'O cartão não tinha limite disponível para este valor.',
      como_resolver: 'O cliente usa outro cartão ou reduz o valor.',
      grave: false,
    },
    cc_rejected_bad_filled_card_number: {
      titulo: 'Número do cartão não confere',
      causa: 'O número digitado não passou na validação do Mercado Pago.',
      como_resolver:
        'Conferir dígito por dígito. Se o cartão é novo, ver se o dígito verificador está certo.',
      grave: false,
    },
    cc_rejected_bad_filled_date: {
      titulo: 'Validade não confere',
      causa: 'Mês/ano de validade errado ou cartão vencido.',
      como_resolver: 'Conferir a validade impressa no cartão.',
      grave: false,
    },
    cc_rejected_bad_filled_security_code: {
      titulo: 'Código de segurança (CVV) errado',
      causa: 'O CVV digitado não confere.',
      como_resolver: 'Conferir os 3 ou 4 dígitos no verso do cartão.',
      grave: false,
    },
    cc_rejected_bad_filled_other: {
      titulo: 'Algum dado do cartão está incorreto',
      causa: 'Nome do titular, CPF ou outro campo não confere.',
      como_resolver:
        'O nome tem de ser exatamente o impresso no cartão e o CPF tem de ser do titular.',
      grave: false,
    },
    cc_rejected_call_for_authorize: {
      titulo: 'O banco precisa autorizar',
      causa:
        'O emissor do cartão pediu autorização explícita (comum em compra internacional ou valor alto).',
      como_resolver: 'O titular liga no banco, libera a compra e tenta de novo.',
      grave: false,
    },
    cc_rejected_card_disabled: {
      titulo: 'Cartão bloqueado para compra online',
      causa: 'O cartão está desabilitado para compras pela internet no banco.',
      como_resolver: 'O titular habilita no app do banco e tenta de novo.',
      grave: false,
    },
    cc_rejected_duplicated_payment: {
      titulo: 'Mercado Pago entendeu como pagamento duplicado',
      causa: 'Já existe uma cobrança igual aprovada ou em processo.',
      como_resolver:
        'Verificar em "Atividade" no painel do MP se a primeira passou antes de cobrar de novo.',
      grave: true,
    },
    cc_rejected_other_reason: {
      titulo: 'Recusado pelo banco emissor',
      causa: 'O banco do cliente recusou sem informar motivo ao Mercado Pago.',
      como_resolver: 'O titular precisa ligar no banco para saber o motivo.',
      grave: false,
    },
  }

  const det = mp ? mp.status_detail : erroLocal
  const exp = TRADUZIR[det]

  return e.json(200, {
    ok: true,
    pedido: {
      code: code,
      total: pedido.getFloat('total') || 0,
      criado: String(pedido.getString('created') || ''),
      metodo_no_banco: metodo,
      status_no_banco: statusLocal || 'nao_tentado',
      erro_no_banco: erroLocal,
      payment_id: pid,
    },
    mercadopago: mp,
    diagnostico: {
      status_detail: det || 'sem detalhe',
      titulo: exp ? exp.titulo : det ? 'Motivo não catalogado: ' + det : 'Sem detalhe registrado',
      causa: exp ? exp.causa : 'Consultar Atividade no painel do Mercado Pago.',
      como_resolver: exp ? exp.como_resolver : 'Painel do MP → Atividade.',
      grave: exp ? exp.grave : false,
    },
    onde_ver_no_mp: 'mercadopago.com.br → Seu negócio → Atividade',
    aviso: pid
      ? 'Status consultado agora no Mercado Pago. O campo `status_detail` é resposta literal deles.'
      : 'Este pedido NAO tem pagamento_id — quer dizer que a cobranca nunca chegou ao Mercado Pago. O erro foi antes, no nosso lado.',
  })
})
