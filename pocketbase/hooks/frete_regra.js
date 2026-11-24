// GET /backend/v1/frete/regra — a regra de frete grátis, num lugar só.
//
// REGRA DEFINIDA PELO DONO (24/11/2026):
//   "frete grátis norte e nordeste acima de 299,90"
//
// Ou seja: **só** para as 16 UFs do Norte e Nordeste, e **só** acima de
// R$ 299,90. O resto do Brasil paga frete normal.
//
// POR QUE UMA ROTA E NÃO UM NÚMERO FIXO NO SITE:
//   a regra precisa valer nos DOIS lados — na cotação (o que o cliente vê) e na
//   criação do pedido (o que ele paga). O Thanos apontou que a rota de pedido
//   não lê `frete_gratis_acima`, então uma regra só no site mostraria R$ 0 e
//   cobraria o frete cheio. Aqui fica a fonte única, e as duas rotas consultam.
routerAdd('GET', '/backend/v1/frete/regra', (e) => {
  return e.json(200, {
    ok: true,
    regra: {
      valor_minimo: 299.9,
      ufs: [
        // NORTE
        'AC',
        'AP',
        'AM',
        'PA',
        'RO',
        'RR',
        'TO',
        // NORDESTE
        'AL',
        'BA',
        'CE',
        'MA',
        'PB',
        'PE',
        'PI',
        'RN',
        'SE',
      ],
      // retirada na loja é sempre grátis, para qualquer UF
      retirada_sempre_gratis: true,
    },
    texto_cliente: 'Frete grátis para Norte e Nordeste acima de R$ 299,90',
    observacao:
      'Vale na cotacao e na criacao do pedido. Fora dessas UFs ou abaixo do valor, o frete e cobrado normalmente.',
  })
})

// POST /backend/v1/frete/avaliar — "este carrinho tem frete grátis?"
// Recebe {uf, subtotal, valor_frete} e devolve o valor final do frete.
//
// Esta é a função que a rota de pedido PRECISA chamar antes de gravar, para o
// cliente não ver R$ 0 na tela e ser cobrado.
routerAdd('POST', '/backend/v1/frete/avaliar', (e) => {
  const body = e.requestInfo().body || {}
  const uf = String(body.uf || '')
    .toUpperCase()
    .trim()
  const subtotal = Number(body.subtotal) || 0
  const valorFrete = Number(body.valor_frete) || 0
  const retirada = !!body.retirada

  const MINIMO = 299.9
  const UFS = [
    'AC',
    'AP',
    'AM',
    'PA',
    'RO',
    'RR',
    'TO',
    'AL',
    'BA',
    'CE',
    'MA',
    'PB',
    'PE',
    'PI',
    'RN',
    'SE',
  ]

  if (retirada) {
    return e.json(200, {
      gratis: true,
      motivo: 'retirada_na_loja',
      frete_final: 0,
      explicacao: 'Retirada na loja é sempre grátis.',
    })
  }

  const ufElegivel = UFS.indexOf(uf) >= 0
  const valorOk = subtotal >= MINIMO
  const gratis = ufElegivel && valorOk

  let explicacao = ''
  if (gratis) {
    explicacao = `Frete grátis: ${uf} é Norte/Nordeste e o pedido passou de R$ ${MINIMO.toFixed(2).replace('.', ',')}.`
  } else if (!ufElegivel && valorOk) {
    explicacao = `Frete grátis só vale para Norte e Nordeste. ${uf || 'UF não informada'} paga frete.`
  } else if (ufElegivel && !valorOk) {
    const falta = MINIMO - subtotal
    explicacao = `Faltam R$ ${falta.toFixed(2).replace('.', ',')} para o frete grátis (Norte/Nordeste acima de R$ ${MINIMO.toFixed(2).replace('.', ',')}).`
  } else {
    explicacao = 'Fora da regra de frete grátis.'
  }

  return e.json(200, {
    gratis: gratis,
    motivo: gratis ? 'regra_norte_nordeste' : 'sem_regra',
    uf: uf,
    uf_elegivel: ufElegivel,
    subtotal: subtotal,
    minimo: MINIMO,
    falta_para_gratis: ufElegivel ? Math.max(0, MINIMO - subtotal) : null,
    frete_original: valorFrete,
    frete_final: gratis ? 0 : valorFrete,
    explicacao: explicacao,
  })
})
