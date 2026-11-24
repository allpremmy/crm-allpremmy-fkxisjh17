// GET /backend/v1/pagamentos/mp-conta — mostra QUAL conta do Mercado Pago está
// conectada e QUAL chave Pix ela usa.
//
// POR QUE EXISTE (dono perguntou em 24/11/2026): "consegue conferir que la tem
// chave aleatoria? se nao me fala onde coloco?"
//
// O Mercado Pago NÃO aceita a chave Pix no corpo da cobrança: ele usa a chave
// cadastrada NA CONTA do Mercado Pago. Então a única forma de responder é
// perguntar à API quais dados a conta tem. Esta rota faz isso e nunca devolve
// o token — só o suficiente para o dono reconhecer a conta.
//
// ROTAS DA API DO MP USADAS:
//   GET /users/me            -> id, nickname, email, país, site
//   GET /v1/payment_methods  -> meios habilitados (pix, cartão)
routerAdd('GET', '/backend/v1/pagamentos/mp-conta', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  let mpToken = ''
  try {
    const cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
    mpToken = cfg.getString('mp_access_token') || ''
  } catch (_) {}
  if (!mpToken) mpToken = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''
  if (!mpToken) {
    return e.json(200, {
      ok: false,
      motivo: 'sem_token',
      mensagem: 'Nenhum token do Mercado Pago configurado.',
    })
  }

  const ler = function (res) {
    let d = res.json
    if (!d && res.body) {
      try {
        d = JSON.parse(
          typeof res.body === 'string' ? res.body : new TextDecoder('utf-8').decode(res.body),
        )
      } catch (_) {
        d = null
      }
    }
    return d
  }

  let conta = null
  let stConta = 0
  try {
    const r = $http.send({
      url: 'https://api.mercadopago.com/users/me',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + mpToken, Accept: 'application/json' },
      timeout: 25,
    })
    stConta = r.statusCode
    conta = ler(r)
  } catch (err) {
    return e.json(200, { ok: false, motivo: 'erro_rede', erro: String(err).slice(0, 140) })
  }

  if (stConta !== 200 || !conta) {
    return e.json(200, {
      ok: false,
      motivo: 'token_recusado',
      status: stConta,
      mensagem: 'O Mercado Pago recusou o token. Reconecte em Pagamentos.',
    })
  }

  // meios de pagamento habilitados
  let meios = []
  try {
    const r2 = $http.send({
      url: 'https://api.mercadopago.com/v1/payment_methods',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + mpToken, Accept: 'application/json' },
      timeout: 25,
    })
    const lista = ler(r2)
    if (Array.isArray(lista)) {
      meios = lista
        .filter((m) => ['pix', 'credit_card', 'debit_card', 'bolbradesco'].indexOf(m.id) >= 0)
        .map((m) => ({ id: m.id, nome: m.name, status: m.status }))
    }
  } catch (_) {}

  return e.json(200, {
    ok: true,
    conta: {
      id: String(conta.id || ''),
      apelido: String(conta.nickname || ''),
      email: String(conta.email || ''),
      pais: String(conta.site_id || conta.country_id || ''),
      tipo: String(conta.account_type || conta.type || ''),
      producao: conta.live_mode === undefined ? null : !!conta.live_mode,
    },
    meios_habilitados: meios,
    chave_pix: {
      onde_fica:
        'A chave Pix NÃO é enviada na cobrança: o Mercado Pago usa a chave cadastrada na CONTA.',
      como_trocar:
        'No app ou site do Mercado Pago (NÃO no AllPremmy): Perfil > Dados da conta > Chaves Pix, ou em mercadopago.com.br > My account > Pix.',
      chave_registrada_no_crm_info:
        'O CRM tem uma chave própria (pix_settings) usada no atendimento pelo WhatsApp. Ela é separada da do gateway.',
    },
    observacao:
      'Se a chave mostrada no QR do Pix for diferente da que você quer, troque na conta do Mercado Pago e gere uma nova cobrança.',
  })
})
