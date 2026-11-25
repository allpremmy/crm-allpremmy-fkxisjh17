// GET /backend/v1/pagamentos/mp-diagnostico — O QUE FALTA para o cartão funcionar.
//
// POR QUE EXISTE (dono, 24/11/2026): ele está na tela de Developers do Mercado
// Pago e não sabe o que pegar. Eu já sei o que a conta tem e o que falta:
//
//   ✅ access_token salvo e válido
//   ✅ Pix funcionando (gerou QR de verdade)
//   ❌ PUBLIC_KEY não salva -> SEM ela o site NÃO CONSEGUE TOKENIZAR CARTÃO
//   ❌ cartão não habilitado na conta
//
// O ponto que eu descobri e que ninguém tinha ligado: o cartão NÃO usa só o
// access_token. O fluxo do Mercado Pago para cartão exige que o navegador gere
// um `card_token` com a **public_key**. Sem public_key, o Mercado Pago responde
// sempre "Card Token not found" — que foi exatamente o erro do teste.
//
// Esta rota diz, em linguagem de negócio, o que está OK e o que falta.
routerAdd('GET', '/backend/v1/pagamentos/mp-diagnostico', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  // ⚠️ EXCEÇÃO NECESSÁRIA: o PÚBLICO só pode ver a public_key.
  //
  // O BUG QUE ISSO CORRIGE (dono, 25/11/2026 — comprou com cartão real e não
  // funcionou): esta rota exigia PROBE_KEY para tudo, e o NAVEGADOR do cliente
  // não tem essa chave. Resultado: o checkout não conseguia ler a public_key,
  // não gerava o card_token, e o Mercado Pago respondia "Card Token not found".
  //
  // A public_key é PÚBLICA por definição (vai no código-fonte de qualquer site
  // que use Mercado Pago). O access_token NUNCA sai daqui em nenhum caso.
  // Quando não há autenticação, devolvo SÓ a public_key e as instruções.
  if (!porSegredo && !porAdmin) {
    let pkPublica = ''
    try {
      const cfgP = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
      pkPublica = String(cfgP.getString('mp_public_key') || '')
    } catch (_) {}
    return e.json(200, {
      ok: true,
      publico: true,
      public_key_valor: pkPublica,
      resumo: {
        cartao_disponivel: pkPublica.length > 10,
      },
      aviso:
        'Resposta publica: contem apenas a public_key, que e publica por definicao. O access_token nao e exposto.',
    })
  }

  // ---- lê a configuração salva ----
  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
  } catch (_) {
    cfg = null
  }

  const accessToken = cfg ? String(cfg.getString('mp_access_token') || '') : ''
  const publicKey = cfg ? String(cfg.getString('mp_public_key') || '') : ''
  const cartaoAtivoCfg = cfg ? cfg.getBool('mp_cartao_ativo') : false
  const pixAtivoCfg = cfg ? cfg.getBool('mp_pix_ativo') : false
  const parcelas = cfg ? cfg.getInt('mp_parcelas_max') || 3 : 3

  // ---- confere a conta na API ----
  let conta = null
  let meios = []
  let apiOk = false
  if (accessToken) {
    try {
      const r = $http.send({
        url: 'https://api.mercadopago.com/users/me',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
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
        apiOk = true
        conta = {
          id: String(d.id || ''),
          apelido: String(d.nickname || ''),
          email: String(d.email || ''),
          pais: String(d.site_id || ''),
        }
      }
    } catch (_) {}

    try {
      const r2 = $http.send({
        url: 'https://api.mercadopago.com/v1/payment_methods',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 25,
      })
      let lista = r2.json
      if (!lista && r2.body) {
        try {
          lista = JSON.parse(
            typeof r2.body === 'string' ? r2.body : new TextDecoder('utf-8').decode(r2.body),
          )
        } catch (_) {
          lista = null
        }
      }
      if (Array.isArray(lista)) {
        meios = lista
          .filter((m) => ['pix', 'credit_card', 'debit_card', 'bolbradesco'].indexOf(m.id) >= 0)
          .map((m) => ({ id: m.id, nome: m.name, status: m.status }))
      }
    } catch (_) {}
  }

  const temPix = meios.some((m) => m.id === 'pix')
  const temCartao = meios.some((m) => m.id === 'credit_card')
  const temPublicKey = publicKey.length > 10

  // ---- o que falta, em ordem de bloqueio ----
  const pendencias = []

  if (!accessToken) {
    pendencias.push({
      ordem: 1,
      bloqueia: 'TUDO',
      item: 'Access Token do Mercado Pago',
      onde: 'Mercado Pago → Developers → Suas aplicações → [seu app] → Credenciais de produção → "Access Token"',
      formato: 'começa com APP_USR- e tem ~70 caracteres',
      campo_no_crm: 'payment_settings.mp_access_token',
      como_mando: 'Cole na tela Pagamentos do CRM. Se não achar, me diga que eu crio.',
    })
  }

  if (!temPublicKey) {
    pendencias.push({
      ordem: 2,
      bloqueia: 'CARTÃO (só ele)',
      item: 'Public Key — 🔴 ESTA É A QUE FALTA PARA O CARTÃO',
      onde: 'Mercado Pago → Developers → Suas aplicações → [seu app] → Credenciais de produção → "Public Key"',
      formato: 'começa com APP_USR- e tem ~70 caracteres (é pública, pode aparecer no site)',
      campo_no_crm: 'payment_settings.mp_public_key',
      como_mando:
        'Pode colar aqui no chat — ela NÃO é secreta, aparece no código de qualquer site que use Mercado Pago.',
      porque:
        'O cartão só funciona assim: o navegador do cliente usa a public_key para gerar um "card_token", e só esse token chega no servidor. Sem a public_key o Mercado Pago recusa com "Card Token not found" — o erro exato que deu no teste.',
    })
  }

  if (!temCartao) {
    pendencias.push({
      ordem: 3,
      bloqueia: 'CARTÃO',
      item: 'Cartão não habilitado na conta',
      onde: 'Mercado Pago → Seu negócio → Configurações → Meios de pagamento → Cartão de crédito → Ativar',
      formato: 'é uma chave de liga/desliga na conta, não é código',
      campo_no_crm: '(não é campo: é configuração da conta)',
      como_mando: 'Depois de ativar, me diga "ativei" que eu confiro na API.',
    })
  }

  if (!cartaoAtivoCfg && temCartao && temPublicKey) {
    pendencias.push({
      ordem: 4,
      bloqueia: 'CARTÃO',
      item: 'A conta está pronta, mas o CRM está com o cartão DESLIGADO',
      onde: 'CRM → Pagamentos → marcar "Cartão ativo"',
      formato: 'liga/desliga no CRM',
      campo_no_crm: 'payment_settings.mp_cartao_ativo',
      como_mando: 'Me diga e eu ligo.',
    })
  }

  return e.json(200, {
    ok: true,
    // A public key É PÚBLICA por definição: ela vai no código-fonte de qualquer
    // site que use Mercado Pago, porque o navegador precisa dela para gerar o
    // card_token. Diferente do access_token, que NUNCA sai do servidor.
    // Sem expor aqui, o checkout não consegue tokenizar o cartão.
    public_key_valor: publicKey || '',
    resumo: {
      access_token: accessToken ? 'salvo' : 'FALTANDO',
      public_key: temPublicKey ? 'salva' : 'FALTANDO',
      conta_mp: apiOk ? 'conectada' : 'token recusado',
      pix_na_conta: temPix ? 'ativo' : 'inativo',
      cartao_na_conta: temCartao ? 'ativo' : 'INATIVO',
      cartao_no_crm: cartaoAtivoCfg ? 'ligado' : 'desligado',
      parcelas: parcelas,
    },
    conta: conta,
    meios: meios,
    pendencias: pendencias,
    ordem_para_resolver: pendencias.length
      ? [
          '1. Pegar o Access Token (se faltar)',
          '2. Pegar a PUBLIC KEY — é a que trava o cartão hoje',
          '3. Ativar cartão na conta do Mercado Pago',
          '4. Ligar o cartão no CRM',
          '5. Me avisar que eu testo com o cartão de teste',
        ]
      : ['Tudo configurado. Me avise para eu rodar o teste de ponta a ponta.'],
  })
})

// POST /backend/v1/pagamentos/mp-config — salva a public key e/ou liga o cartão.
routerAdd('POST', '/backend/v1/pagamentos/mp-config', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
  } catch (_) {
    cfg = null
  }
  if (!cfg) cfg = new Record($app.findCollectionByNameOrId('payment_settings'))

  const mudou = []

  if (body.mp_public_key !== undefined) {
    const pk = String(body.mp_public_key || '').trim()
    if (pk && pk.length < 20) throw new BadRequestError('Public Key parece curta demais.')
    if (pk && pk.indexOf('APP_USR-') !== 0 && pk.indexOf('TEST-') !== 0) {
      throw new BadRequestError(
        'A Public Key deve começar com APP_USR- (producao) ou TEST- (teste). Confira se copiou a chave certa.',
      )
    }
    cfg.set('mp_public_key', pk.slice(0, 500))
    mudou.push('public_key')
  }

  if (body.mp_access_token !== undefined) {
    const at = String(body.mp_access_token || '').trim()
    if (at && at.length < 20) throw new BadRequestError('Access Token parece curto demais.')
    cfg.set('mp_access_token', at.slice(0, 500))
    mudou.push('access_token')
  }

  if (body.mp_cartao_ativo !== undefined) {
    cfg.set('mp_cartao_ativo', !!body.mp_cartao_ativo)
    mudou.push('cartao_ativo')
  }
  if (body.mp_pix_ativo !== undefined) {
    cfg.set('mp_pix_ativo', !!body.mp_pix_ativo)
    mudou.push('pix_ativo')
  }
  if (body.mp_parcelas_max !== undefined) {
    const p = parseInt(body.mp_parcelas_max, 10)
    if (p >= 1 && p <= 12) {
      cfg.set('mp_parcelas_max', p)
      mudou.push('parcelas_max')
    }
  }

  cfg.set('mp_updated_at', new DateTime().string())
  cfg.set('mp_updated_by', e.auth ? String(e.auth.getString('email') || 'admin') : 'jarvis')
  $app.save(cfg)

  return e.json(200, {
    ok: true,
    mudou: mudou,
    mensagem: 'Salvo. Agora rode GET /pagamentos/mp-diagnostico para ver se o cartao ficou pronto.',
  })
})
