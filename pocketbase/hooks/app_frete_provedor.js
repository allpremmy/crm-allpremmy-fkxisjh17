// GET /backend/v1/app/frete — cotação REAL nas transportadoras.
//
// Ordem de tentativa (configurável em /integracoes > Frete):
//   1. Melhor Envio  (API gratuita, agrega Correios + Jadlog + Loggi + Azul +
//                     LATAM + J&T; exige OAuth do dono)
//   2. SuperFrete    (API gratuita; Correios + Jadlog + Loggi + J&T; token simples)
//   3. Tabela de faixas de CEP (PLANO B: se o provedor falhar ou não estiver
//      configurado, o cliente não fica sem frete)
//
// Regra de ouro: o app NUNCA recebe frete calculado no aparelho.
routerAdd('GET', '/backend/v1/app/frete', (e) => {
  const q = e.request.url.query()
  const cepDestino = String(q.get('cep') || '').replace(/\D/g, '')
  const total = parseFloat(String(q.get('total') || '0')) || 0
  // itens para peso/dimensão: "id:qty,id:qty" (opcional)
  const itensParam = String(q.get('itens') || '')

  if (cepDestino.length !== 8) {
    throw new BadRequestError('Informe um CEP válido com 8 dígitos.')
  }

  // ---------------- configuração ----------------
  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('shipping_settings', 'id != ""', {})
  } catch (_) {
    cfg = null
  }
  const provedor = cfg ? cfg.getString('provedor') || 'tabela' : 'tabela'
  const ativo = cfg ? cfg.getBool('ativo') : true
  const cepOrigem = cfg ? String(cfg.getString('cep_origem') || '').replace(/\D/g, '') : ''
  const token = cfg ? cfg.getString('token') : ''
  const userAgent = cfg
    ? cfg.getString('user_agent') || 'AllPremmyCRM/1.0 (contato@allpremmy.com.br)'
    : 'AllPremmyCRM/1.0'
  const sandbox = cfg ? cfg.getBool('sandbox') : false
  const margem = cfg ? cfg.getFloat('margem_pct') || 0 : 0
  const somarMargem = cfg ? cfg.getBool('somar_margem') : false
  const gratisAcima = cfg ? cfg.getFloat('frete_gratis_acima') || 0 : 0

  // ---------------- peso e dimensões ----------------
  // Soma o peso dos itens do carrinho; se não vier, usa o padrão da config.
  let peso = cfg ? cfg.getFloat('peso_padrao') || 0.3 : 0.3
  let altura = cfg ? cfg.getFloat('altura_padrao') || 6 : 6
  let largura = cfg ? cfg.getFloat('largura_padrao') || 24 : 24
  let comprimento = cfg ? cfg.getFloat('comprimento_padrao') || 30 : 30
  if (itensParam) {
    let pesoSoma = 0
    let maiorAltura = 0
    let maiorLargura = 0
    let maiorComprimento = 0
    const pares = itensParam.split(',')
    for (let i = 0; i < pares.length; i++) {
      const partes = pares[i].split(':')
      const pid = partes[0]
      const qtd = parseInt(partes[1], 10) || 1
      if (!pid) continue
      try {
        const p = $app.findRecordById('products', pid)
        const pw = p.getFloat('peso_kg') || 0
        pesoSoma += (pw > 0 ? pw : 0.3) * qtd
        const ph = p.getFloat('altura_cm') || 0
        const pl = p.getFloat('largura_cm') || 0
        const pc = p.getFloat('comprimento_cm') || 0
        if (ph > maiorAltura) maiorAltura = ph
        if (pl > maiorLargura) maiorLargura = pl
        if (pc > maiorComprimento) maiorComprimento = pc
      } catch (_) {
        pesoSoma += 0.3 * qtd
      }
    }
    if (pesoSoma > 0) peso = Math.round(pesoSoma * 1000) / 1000
    if (maiorAltura > 0) altura = maiorAltura
    if (maiorLargura > 0) largura = maiorLargura
    if (maiorComprimento > 0) comprimento = maiorComprimento
  }
  // mínimo aceito pelas transportadoras
  if (peso < 0.1) peso = 0.1
  if (altura < 2) altura = 2
  if (largura < 11) largura = 11
  if (comprimento < 16) comprimento = 16
  // limite dos Correios
  const soma = altura + largura + comprimento
  if (soma > 200) {
    const fator = 200 / soma
    altura = Math.floor(altura * fator)
    largura = Math.floor(largura * fator)
    comprimento = Math.floor(comprimento * fator)
  }

  const opcoes = []
  const erros = []

  // retirada na loja sempre existe (padrão Reserva)
  try {
    const lojas = $app.findRecordsByFilter(
      'store_units',
      'ativa = true && retirada = true',
      'ordem',
      5,
      0,
    )
    if (lojas.length > 0) {
      opcoes.push({
        tipo: 'retirada',
        servico: 'Retirar na loja',
        transportadora: 'AllPremmy',
        valor: 0,
        prazo_dias: 1,
        lojas: lojas.length,
        observacao: 'Sem custo. Avisamos quando estiver pronto.',
        provedor: 'loja',
      })
    }
  } catch (_) {}

  // ---------------- 1) Melhor Envio ----------------
  if (ativo && provedor === 'melhor_envio' && token && cepOrigem) {
    const base = sandbox ? 'https://sandbox.melhorenvio.com.br' : 'https://melhorenvio.com.br'
    const corpo = {
      from: { postal_code: cepOrigem },
      to: { postal_code: cepDestino },
      products: [
        {
          id: 'carrinho',
          width: largura,
          height: altura,
          length: comprimento,
          weight: peso,
          insurance_value: Math.max(1, total),
          quantity: 1,
        },
      ],
      options: { receipt: false, own_delivery: false },
    }
    const res = $http.send({
      url: base + '/api/v2/me/shipment/calculate',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': userAgent,
      },
      body: JSON.stringify(corpo),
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
      for (let i = 0; i < data.length; i++) {
        const s = data[i]
        if (s.error) continue
        const preco = parseFloat(s.custom_price || s.price)
        const prazo = parseInt(s.custom_delivery_time || s.delivery_time, 10) || 0
        if (!(preco > 0)) continue
        opcoes.push({
          tipo: 'entrega',
          servico: s.name,
          transportadora: s.company ? s.company.name : '',
          servico_id: String(s.id),
          valor: Math.round(preco * 100) / 100,
          prazo_dias: prazo,
          provedor: 'melhor_envio',
        })
      }
    } else {
      erros.push('melhor_envio: HTTP ' + res.statusCode)
    }
  }

  // ---------------- 2) SuperFrete ----------------
  if (ativo && provedor === 'superfrete' && token && cepOrigem) {
    const base = sandbox ? 'https://sandbox.superfrete.com' : 'https://api.superfrete.com'
    // serviços: 1=PAC 2=SEDEX 17=Mini Envios 3=Jadlog .Package 4=Jadlog .Com 31=Loggi
    const corpo = {
      from: { postal_code: cepOrigem },
      to: { postal_code: cepDestino },
      services: '1,2,17,3,4,31',
      options: { own_delivery: false, non_commercial: true, insurance_value: Math.max(1, total) },
      package: { height: altura, width: largura, length: comprimento, weight: peso },
    }
    const res = $http.send({
      url: base + '/api/v0/calculator',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': userAgent,
      },
      body: JSON.stringify(corpo),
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
    if (res.statusCode === 200 && data && Array.isArray(data)) {
      for (let i = 0; i < data.length; i++) {
        const s = data[i]
        if (s.error) continue
        const preco = parseFloat(s.price)
        if (!(preco > 0)) continue
        opcoes.push({
          tipo: 'entrega',
          servico: String(s.name || ''),
          transportadora: String(s.company && s.company.name ? s.company.name : ''),
          servico_id: String(s.id || ''),
          valor: Math.round(preco * 100) / 100,
          prazo_dias: parseInt(s.delivery_time, 10) || 0,
          provedor: 'superfrete',
        })
      }
    } else {
      erros.push('superfrete: HTTP ' + res.statusCode)
    }
  }

  // ---------------- 3) PLANO B: tabela de faixas ----------------
  const temEntrega = opcoes.some(function (o) {
    return o.tipo === 'entrega'
  })
  if (!temEntrega) {
    const zonas = $app.findRecordsByFilter('shipping_zones', 'ativa = true', 'ordem', 50, 0)
    let escolhida = null
    let melhorPrefixo = -1
    for (let i = 0; i < zonas.length; i++) {
      if (zonas[i].getBool('retirada_loja')) continue
      const prefixo = String(zonas[i].getString('cep_prefixo') || '')
      if (prefixo && cepDestino.indexOf(prefixo) === 0 && prefixo.length > melhorPrefixo) {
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
    if (escolhida) {
      opcoes.push({
        tipo: 'entrega',
        servico: escolhida.getString('nome'),
        transportadora: 'Tabela AllPremmy',
        servico_id: escolhida.id,
        valor: escolhida.getFloat('valor') || 0,
        prazo_dias: escolhida.getInt('prazo_dias') || 5,
        provedor: 'tabela',
        observacao: 'Valor de tabela própria.',
      })
    }
  }

  // ---------------- frete grátis e margem ----------------
  for (let i = 0; i < opcoes.length; i++) {
    const o = opcoes[i]
    if (o.tipo !== 'entrega') continue
    // margem operacional (embalagem, etc.) opcional
    if (somarMargem && margem > 0) {
      o.valor = Math.round(o.valor * (1 + margem / 100) * 100) / 100
    }
    // frete grátis: só quando o lojista configurou um valor
    if (gratisAcima > 0 && total >= gratisAcima) {
      o.valor_original = o.valor
      o.valor = 0
      o.observacao =
        'Frete grátis por compra acima de R$ ' + gratisAcima.toFixed(2).replace('.', ',')
    }
  }

  // ordena por preço
  opcoes.sort(function (a, b) {
    if (a.tipo === 'retirada' && b.tipo !== 'retirada') return -1
    if (b.tipo === 'retirada' && a.tipo !== 'retirada') return 1
    return a.valor - b.valor
  })

  if (cfg && erros.length > 0) {
    try {
      cfg.set('ultimo_erro', erros.join(' | ').slice(0, 500))
      $app.save(cfg)
    } catch (_) {}
  }

  return e.json(200, {
    cep: cepDestino,
    disponivel: opcoes.length > 0,
    total_compra: total,
    peso: Math.round(peso * 1000) / 1000,
    medidas: { altura: altura, largura: largura, comprimento: comprimento },
    provedor_usado: temEntrega ? provedor : 'tabela',
    opcoes: opcoes,
  })
})
