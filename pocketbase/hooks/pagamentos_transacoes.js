// GET /backend/v1/pagamentos/transacoes — o que aconteceu com cada cobrança.
//
// POR QUE EXISTE (dono, 25/11/2026): "escolhi cartão e preenchi os dados
// corretos do cartão real, verificar qual foi o erro".
//
// Sem isso eu não tenho como dizer o motivo real — o painel do Mercado Pago
// tem a resposta, mas o dono não sabe onde procurar e eu não posso adivinhar.
// Esta rota mostra as últimas tentativas com o **motivo literal** que o
// gateway devolveu (`status_detail`), traduzido para linguagem de negócio.
routerAdd('GET', '/backend/v1/pagamentos/transacoes', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const limite = Math.min(parseInt(q.limite, 10) || 20, 60)

  let pedidos = []
  try {
    pedidos = $app.findRecordsByFilter('orders', '', '-created', limite * 3, 0)
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 140) })
  }

  // tradução do status_detail do Mercado Pago em linguagem de negócio.
  // Fonte: documentação de `status_detail` do MP. Quando não conheço o código,
  // mostro o código cru — nunca invento explicação.
  const EXPLICACAO = {
    cc_rejected_high_risk: {
      titulo: 'Recusado pela análise de risco do Mercado Pago',
      dica: 'O antifraude do MP recusou. Acontece com cartão de TESTE em conta de produção, ou quando o CPF/e-mail do comprador não bate com o titular do cartão. Tentar com cartão real e dados do próprio titular resolve.',
      grave: false,
    },
    cc_rejected_insufficient_amount: {
      titulo: 'Saldo/limite insuficiente no cartão',
      dica: 'O cartão não tinha limite disponível. O cliente precisa usar outro cartão.',
      grave: false,
    },
    cc_rejected_bad_filled_card_number: {
      titulo: 'Número do cartão incorreto',
      dica: 'O número digitado não é válido. Confira dígito por dígito.',
      grave: false,
    },
    cc_rejected_bad_filled_date: {
      titulo: 'Validade do cartão incorreta',
      dica: 'A data de validade não confere com o cartão.',
      grave: false,
    },
    cc_rejected_bad_filled_security_code: {
      titulo: 'CVV incorreto',
      dica: 'O código de segurança está errado.',
      grave: false,
    },
    cc_rejected_bad_filled_other: {
      titulo: 'Algum dado do cartão está incorreto',
      dica: 'Confira nome impresso, CPF do titular e número.',
      grave: false,
    },
    cc_rejected_call_for_authorize: {
      titulo: 'O banco precisa autorizar a compra',
      dica: 'O cliente deve ligar no banco e liberar a transação.',
      grave: false,
    },
    cc_rejected_duplicated_payment: {
      titulo: 'Pagamento duplicado',
      dica: 'O MP entendeu que já houve cobrança igual. Verificar se o pedido já foi pago.',
      grave: true,
    },
    cc_rejected_card_disabled: {
      titulo: 'Cartão desabilitado para compras online',
      dica: 'O cliente precisa habilitar compra pela internet no banco.',
      grave: false,
    },
    cc_rejected_other_reason: {
      titulo: 'Recusado pelo emissor do cartão',
      dica: 'O banco do cliente recusou sem informar motivo.',
      grave: false,
    },
    pending_contingency: {
      titulo: 'Em análise (contingência do MP)',
      dica: 'O Mercado Pago está analisando. O resultado sai em alguns minutos.',
      grave: false,
    },
    pending_review_manual: {
      titulo: 'Em revisão manual do Mercado Pago',
      dica: 'O MP vai analisar manualmente. Pode levar até algumas horas.',
      grave: false,
    },
    accredited: { titulo: 'Aprovado', dica: 'Pagamento aprovado.', grave: false },
    'Forma de pagamento invalida.': {
      titulo: 'Forma de pagamento inválida (erro do site, não do cartão)',
      dica: 'O site mandou um método que o CRM não aceita. Corrigido em 24/11.',
      grave: true,
    },
  }

  // O CRM não guarda o `status_detail` no banco — só o status e o erro local.
  // Então eu PERGUNTO ao Mercado Pago qual foi o motivo de cada cobrança. É a
  // única forma de responder "qual foi o erro" com o dado real, não com palpite.
  let mpToken = ''
  try {
    const cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
    mpToken = cfg.getString('mp_access_token') || ''
  } catch (_) {}
  if (!mpToken) mpToken = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''

  const consultarMp = function (paymentId) {
    if (!paymentId || !mpToken) return null
    try {
      const r = $http.send({
        url: 'https://api.mercadopago.com/v1/payments/' + paymentId,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + mpToken, Accept: 'application/json' },
        timeout: 25,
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
        return {
          status: String(d.status || ''),
          detail: String(d.status_detail || ''),
          metodo: String((d.payment_method_id || '') + ''),
          bandeira: String((d.payment_method && d.payment_method.id) || ''),
          valor: d.transaction_amount,
        }
      }
    } catch (_) {}
    return null
  }

  const lista = []
  for (let i = 0; i < pedidos.length && lista.length < limite; i++) {
    const p = pedidos[i]
    let metodo = String(p.getString('pagamento_metodo') || '')
    let status = String(p.getString('pagamento_status') || '')
    const erro = String(p.getString('pagamento_erro') || '')
    const pid = String(p.getString('pagamento_id') || '')
    if (!metodo && !status && !erro) continue

    // pergunta ao Mercado Pago o motivo exato
    const mp = consultarMp(pid)
    if (mp && mp.status) status = mp.status

    const chave = (mp && mp.detail) || String(p.getString('pagamento_status_detail') || '') || erro
    const exp = EXPLICACAO[chave]

    lista.push({
      code: String(p.getString('code') || ''),
      quando: String(p.getString('created') || ''),
      total: p.getFloat('total') || 0,
      metodo: metodo,
      status: status || 'nao_tentado',
      status_detail: chave,
      motivo: exp
        ? exp.titulo
        : chave
          ? 'Motivo não catalogado: ' + chave
          : 'Sem detalhe registrado',
      o_que_fazer: exp
        ? exp.dica
        : 'Consultar o painel do Mercado Pago para o detalhe desta cobrança.',
      erro_local: erro ? erro.slice(0, 200) : '',
      payment_id: pid,
      consultado_no_mp: !!mp,
      bandeira: mp ? mp.bandeira || mp.metodo : '',
    })
  }

  const comErro = lista.filter((t) => t.status === 'rejected' || t.erro_local)
  const aprovados = lista.filter((t) => t.status === 'approved')

  return e.json(200, {
    ok: true,
    total_analisado: lista.length,
    aprovados: aprovados.length,
    com_problema: comErro.length,
    transacoes: lista,
    onde_ver_no_mp:
      'mercadopago.com.br → Seu negócio → Atividade (ou Cobranças). Lá aparece o motivo completo de cada recusa.',
    observacao:
      'O `status_detail` é a resposta literal do Mercado Pago. Não é interpretação minha.',
  })
})
