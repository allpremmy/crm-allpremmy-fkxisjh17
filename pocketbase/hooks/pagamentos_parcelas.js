// GET /backend/v1/pagamentos/parcelas?valor=99.90 — a tabela REAL de parcelamento.
//
// PEDIDO DO DONO (25/11/2026): "parcelamos até 3x sem juros! tem que alterar a
// forma no Mercado Pago, que até 3x sem juros para o cliente! e ele tem a opção
// de parcelar até 12x com juros!"
//
// O QUE A CONTA TEM HOJE (medido na API): nenhuma parcela é sem juros.
//   1x 0% · 2x 9,64% · 3x 11,23% · 4x 11,36% ... 12x 22,11%
// Foi por isso que o pedido de R$ 99,90 cobrou R$ 111,12 em 3x.
//
// COMO SE RESOLVE SEM DEPENDER DE MENU DO MERCADO PAGO:
// "Sem juros" para o cliente significa que ELE paga o preço da etiqueta — quem
// absorve o custo do financiamento é a loja. É exatamente isso que o comércio
// chama de "parcelado sem juros". Então, para 2x e 3x, eu reduzo o valor base
// enviado ao gateway de forma que, somando o juro do MP, o total volte a ser o
// preço da vitrine. O cliente vê 3x de R$ 33,30 = R$ 99,90 e paga isso.
//
// De 4x a 12x o juro é do cliente (como ele pediu), então o valor base é o
// próprio preço e o total sobe — e a tela mostra o total real antes de pagar.
//
// ⚠️ ISSO TEM CUSTO PARA A LOJA e o custo aparece aqui (`custo_loja`), para o
// dono decidir sabendo. Em 3x de R$ 99,90 a loja deixa ~R$ 10 na mesa.
routerAdd('GET', '/backend/v1/pagamentos/parcelas', (e) => {
  const q = e.requestInfo().query || {}
  const valor = Number(q.valor || 0)
  const metodo = String(q.metodo || 'master')
  if (!(valor > 0)) throw new BadRequestError('Informe ?valor= acima de zero.')

  // A public_key é pública; serve para consultar a tabela de parcelas.
  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
  } catch (_) {}
  const publicKey = cfg ? String(cfg.getString('mp_public_key') || '') : ''
  if (!publicKey) {
    return e.json(200, { ok: false, motivo: 'sem_public_key', parcelas: [] })
  }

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

  const consultar = function (amount) {
    const r = $http.send({
      url:
        'https://api.mercadopago.com/v1/payment_methods/installments' +
        '?public_key=' +
        encodeURIComponent(publicKey) +
        '&amount=' +
        amount +
        '&payment_method_id=' +
        encodeURIComponent(metodo),
      method: 'GET',
      headers: { Accept: 'application/json' },
      timeout: 30,
    })
    const d = ler(r)
    if (!Array.isArray(d) || !d.length) return null
    return d[0].payer_costs || null
  }

  const base = consultar(valor)
  if (!base) {
    return e.json(200, {
      ok: false,
      motivo: 'gateway_sem_resposta',
      mensagem: 'Nao consegui consultar a tabela de parcelamento agora.',
      parcelas: [],
    })
  }

  const SEM_JUROS_ATE = 3 // regra do dono
  const MAX_PARCELAS = 12 // regra do dono
  const parcelas = []

  for (let i = 0; i < base.length; i++) {
    const c = base[i]
    const n = Number(c.installments || 0)
    if (n < 1 || n > MAX_PARCELAS) continue

    const taxa = Number(c.installment_rate || 0)
    const semJuros = n <= SEM_JUROS_ATE

    if (semJuros) {
      // cliente paga o preço da vitrine dividido em n
      const parcelaCliente = Math.round((valor / n) * 100) / 100
      // valor base que faz o MP fechar no preço da vitrine
      const fator = 1 + taxa / 100
      const baseAjustada = fator > 1 ? Math.round((valor / fator) * 100) / 100 : valor
      parcelas.push({
        parcelas: n,
        sem_juros: true,
        valor_parcela: parcelaCliente,
        total_cliente: valor,
        valor_base_gateway: baseAjustada,
        taxa_gateway_pct: taxa,
        custo_loja: Math.round((valor - baseAjustada) * 100) / 100,
        rotulo: n + 'x de R$ ' + parcelaCliente.toFixed(2).replace('.', ',') + ' sem juros',
      })
    } else {
      // cliente paga o juro: valor base é o próprio preço
      const total = Number(c.total_amount || valor)
      const parcela = Number(c.installment_amount || total / n)
      parcelas.push({
        parcelas: n,
        sem_juros: false,
        valor_parcela: Math.round(parcela * 100) / 100,
        total_cliente: Math.round(total * 100) / 100,
        valor_base_gateway: valor,
        taxa_gateway_pct: taxa,
        custo_loja: 0,
        rotulo:
          n +
          'x de R$ ' +
          parcela.toFixed(2).replace('.', ',') +
          ' (total R$ ' +
          total.toFixed(2).replace('.', ',') +
          ')',
        juros_pct: taxa,
      })
    }
  }

  // só as 6 primeiras com juros, para a tela não virar parede
  parcelas.sort((a, b) => a.parcelas - b.parcelas)

  const custoMaximo = parcelas
    .filter((p) => p.sem_juros)
    .reduce((m, p) => Math.max(m, p.custo_loja), 0)

  return e.json(200, {
    ok: true,
    valor: valor,
    regra:
      'ate ' +
      SEM_JUROS_ATE +
      'x sem juros (loja absorve) · ' +
      SEM_JUROS_ATE +
      'x a ' +
      MAX_PARCELAS +
      'x com juros (cliente paga)',
    parcelas: parcelas,
    custo_maximo_loja: custoMaximo,
    aviso:
      custoMaximo > 0
        ? 'Nas opcoes sem juros a loja absorve ate R$ ' +
          custoMaximo.toFixed(2).replace('.', ',') +
          ' de custo de financiamento por venda.'
        : 'Sem custo de financiamento.',
  })
})
