// Rotas de configuracao da integracao de pagamentos (Mercado Pago).
//
// Por que existe: o token do Mercado Pago precisa ser guardado cifrado e
// trocado de tempos em tempos. Sem uma tela, o dono dependeria de painel
// tecnico para cada troca.
//
// SEGURANCA — o que esta rota faz e o que NAO faz:
//   - Aceita gravar o token (POST) apenas de usuario com role admin.
//   - Nunca devolve o valor do token. Nem para admin. So o estado:
//     existe/nao existe, os 4 primeiros e os 4 ultimos caracteres, e data.
//     Assim o dono confere que colou a chave certa sem que o token trafegue.
//   - Grava em `payment_settings`, colecao fechada para leitura pelo frontend
//     (listRule/viewRule = admin), e o token fica em campo de texto nao
//     exposto por regra publica.
//   - Registra quem trocou e quando (trilha de auditoria).

const ADMIN_ONLY = '@request.auth.id != "" && @request.auth.role = "admin"'

// ---------------------------------------------------------------------------
// GET /backend/v1/pagamentos/status — estado da integracao
// ---------------------------------------------------------------------------
routerAdd(
  'GET',
  '/backend/v1/pagamentos/status',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    const isAdmin = e.auth.getString('role') === 'admin'

    // config salva em colecao (nao no segredo) para permitir troca pela tela
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
    } catch (_) {
      cfg = null
    }

    const tokenCol = cfg ? cfg.getString('mp_access_token') : ''
    const tokenSecret = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''
    const token = tokenCol || tokenSecret

    // mascaramento: 4 primeiros + 4 ultimos. O meio nunca sai daqui.
    let masked = ''
    if (token) {
      if (token.length <= 12) {
        masked = '•'.repeat(token.length)
      } else {
        masked = token.slice(0, 4) + '•'.repeat(Math.min(24, token.length - 8)) + token.slice(-4)
      }
    }

    // o Mercado Pago distingue producao de teste pelo prefixo
    let ambiente = ''
    if (token.indexOf('APP_USR-') === 0) ambiente = 'producao'
    else if (token.indexOf('TEST-') === 0) ambiente = 'teste'
    else if (token) ambiente = 'desconhecido'

    return e.json(200, {
      mercadopago: {
        configurado: !!token,
        origem: tokenCol ? 'crm' : tokenSecret ? 'segredo_do_sistema' : '',
        mascarado: isAdmin ? masked : '',
        ambiente: ambiente,
        pode_editar: isAdmin,
        atualizado_em: cfg ? cfg.getString('mp_updated_at') : '',
        atualizado_por: isAdmin && cfg ? cfg.getString('mp_updated_by') : '',
        pix_ativo: cfg ? cfg.getBool('mp_pix_ativo') : true,
        cartao_ativo: cfg ? cfg.getBool('mp_cartao_ativo') : true,
        parcelas_max: cfg ? cfg.getInt('mp_parcelas_max') || 3 : 3,
      },
      // o que o app precisa saber para mostrar ou esconder a opcao de pagar
      app_pode_cobrar: !!token,
    })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// POST /backend/v1/pagamentos/mercadopago — grava o token (admin)
// ---------------------------------------------------------------------------
routerAdd(
  'POST',
  '/backend/v1/pagamentos/mercadopago',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('Apenas administradores alteram a integracao de pagamentos.')
    }

    const body = e.requestInfo().body || {}
    const token = String(body.access_token || '').trim()

    if (!token) throw new BadRequestError('Informe o Access Token.')
    if (token.length < 20) throw new BadRequestError('O Access Token parece incompleto.')
    if (/\s/.test(token)) {
      throw new BadRequestError('O Access Token nao pode conter espacos ou quebras de linha.')
    }

    const cfgCol = $app.findCollectionByNameOrId('payment_settings')
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
    } catch (_) {
      cfg = null
    }
    if (!cfg) cfg = new Record(cfgCol)

    cfg.set('mp_access_token', token)
    cfg.set('mp_updated_at', new DateTime().string())
    cfg.set(
      'mp_updated_by',
      (e.auth.getString('name') || e.auth.getString('email') || 'admin').slice(0, 120),
    )
    if (body.pix_ativo !== undefined) cfg.set('mp_pix_ativo', !!body.pix_ativo)
    if (body.cartao_ativo !== undefined) cfg.set('mp_cartao_ativo', !!body.cartao_ativo)
    if (body.parcelas_max !== undefined) {
      const p = parseInt(body.parcelas_max, 10)
      if (p >= 1 && p <= 12) cfg.set('mp_parcelas_max', p)
    }
    $app.save(cfg)

    // avisa do risco de ter colado token de teste em producao
    let aviso = ''
    if (token.indexOf('TEST-') === 0) {
      aviso =
        'ATENCAO: este parece ser um Access Token de TESTE. Com ele o pagamento nao cobra de verdade.'
    } else if (token.indexOf('APP_USR-') !== 0) {
      aviso =
        'O token nao comeca com APP_USR- (producao) nem com TEST-. Confira se copiou o campo certo.'
    }

    return e.json(200, {
      ok: true,
      configurado: true,
      ambiente:
        token.indexOf('APP_USR-') === 0
          ? 'producao'
          : token.indexOf('TEST-') === 0
            ? 'teste'
            : 'desconhecido',
      mascarado: token.slice(0, 4) + '•'.repeat(Math.min(24, token.length - 8)) + token.slice(-4),
      aviso: aviso,
    })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// POST /backend/v1/pagamentos/testar — valida o token contra o Mercado Pago
// Nao cobra nada: so consulta o proprio usuario na API do Mercado Pago.
// ---------------------------------------------------------------------------
routerAdd(
  'POST',
  '/backend/v1/pagamentos/testar',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('Apenas administradores testam a integracao.')
    }

    let token = ''
    try {
      const cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
      token = cfg.getString('mp_access_token')
    } catch (_) {
      token = ''
    }
    if (!token) token = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''
    if (!token) throw new BadRequestError('Nenhum token salvo ainda.')

    const res = $http.send({
      url: 'https://api.mercadopago.com/users/me',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 20,
    })

    let data = res.json
    if (!data) {
      try {
        data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
      } catch (_) {
        data = null
      }
    }

    if (res.statusCode !== 200) {
      const msg =
        data && (data.message || data.error)
          ? String(data.message || data.error)
          : 'O Mercado Pago recusou o token (HTTP ' + res.statusCode + ').'
      return e.json(200, { ok: false, erro: msg })
    }

    return e.json(200, {
      ok: true,
      conta: {
        id: data && data.id ? String(data.id) : '',
        apelido: data && data.nickname ? String(data.nickname) : '',
        email: data && data.email ? String(data.email) : '',
        pais: data && data.site_id ? String(data.site_id) : '',
      },
      mensagem: 'Token valido. O Mercado Pago reconheceu a conta.',
    })
  },
  $apis.requireAuth(),
)
