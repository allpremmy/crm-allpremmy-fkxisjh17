// GET/POST /backend/v1/pix/chave — a chave Pix oficial da loja, num lugar so.
//
// POR QUE EXISTE: a chave circula em tres lugares (atendimento no WhatsApp,
// app e site) e ja existem dois e-mails parecidos (allpremmy2@ e allpremmy@).
// Se cada pessoa do time mandar uma chave diferente, o cliente desconfia e
// aumenta a chance de golpe. Aqui fica a versao oficial, com trilha de quem
// trocou e quando.
//
// SEGURANCA: leitura para qualquer usuario logado (quem atende precisa ver),
// escrita apenas para admin. A chave NAO e segredo — ela e publica por
// natureza — mas o registro de qual e a oficial precisa ser confiavel.
routerAdd('GET', '/backend/v1/pix/chave', (e) => {
  // acesso por segredo para integracao interna (nao expoe a chave a mais
  // ninguem: a chave Pix e publica por natureza, e quem a usa e o atendimento)
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  if (!e.auth && !porSegredo) throw new ForbiddenError('Faca login.')

  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('pix_settings', 'id != ""', {})
  } catch (_) {
    cfg = null
  }

  // fallback: segredo do sistema / padrao conhecido
  const doSegredo = $secrets.get('PIX_CHAVE_OFICIAL') || ''
  const chave = cfg && cfg.getString('chave') ? cfg.getString('chave') : doSegredo

  return e.json(200, {
    configurada: !!chave,
    chave: chave,
    tipo: cfg ? cfg.getString('tipo') : '',
    titular: cfg ? cfg.getString('titular') : '',
    favorecido: cfg ? cfg.getString('favorecido') : '',
    banco: cfg ? cfg.getString('banco') : '',
    desconto_pix_pct: cfg ? cfg.getFloat('desconto_pix_pct') : 5,
    vale_no_app: cfg ? cfg.getBool('vale_no_app') : true,
    vale_no_whatsapp: cfg ? cfg.getBool('vale_no_whatsapp') : true,
    vale_na_loja: cfg ? cfg.getBool('vale_na_loja') : false,
    atualizado_em: cfg ? cfg.getString('atualizado_em') : '',
    atualizado_por: cfg ? cfg.getString('atualizado_por') : '',
    observacao: cfg ? cfg.getString('observacao') : '',
    pode_editar: e.auth ? e.auth.getString('role') === 'admin' : false,
  })
})

routerAdd(
  'POST',
  '/backend/v1/pix/chave',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('Apenas administradores alteram a chave Pix.')
    }

    const body = e.requestInfo().body || {}
    const chave = String(body.chave || '').trim()
    if (!chave) throw new BadRequestError('Informe a chave Pix.')

    // detecta o tipo pelo formato, para reduzir erro humano
    let tipo = 'outro'
    const digitos = chave.replace(/\D/g, '')
    if (chave.indexOf('@') > 0) tipo = 'email'
    else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chave))
      tipo = 'aleatoria'
    else if (digitos.length === 11) tipo = 'cpf'
    else if (digitos.length === 14) tipo = 'cnpj'
    else if (digitos.length === 10 || digitos.length === 13) tipo = 'telefone'

    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('pix_settings', 'id != ""', {})
    } catch (_) {
      cfg = null
    }
    if (!cfg) cfg = new Record($app.findCollectionByNameOrId('pix_settings'))

    cfg.set('chave', chave.slice(0, 200))
    cfg.set('tipo', tipo)
    if (body.titular !== undefined) cfg.set('titular', String(body.titular).slice(0, 120))
    if (body.favorecido !== undefined) cfg.set('favorecido', String(body.favorecido).slice(0, 120))
    if (body.banco !== undefined) cfg.set('banco', String(body.banco).slice(0, 80))
    if (body.desconto_pix_pct !== undefined) {
      const p = parseFloat(body.desconto_pix_pct)
      if (!isNaN(p) && p >= 0 && p <= 30) cfg.set('desconto_pix_pct', p)
    }
    if (body.vale_no_app !== undefined) cfg.set('vale_no_app', !!body.vale_no_app)
    if (body.vale_no_whatsapp !== undefined) cfg.set('vale_no_whatsapp', !!body.vale_no_whatsapp)
    if (body.vale_na_loja !== undefined) cfg.set('vale_na_loja', !!body.vale_na_loja)
    if (body.observacao !== undefined) cfg.set('observacao', String(body.observacao).slice(0, 1000))
    cfg.set('atualizado_em', new DateTime().string())
    cfg.set(
      'atualizado_por',
      (e.auth.getString('name') || e.auth.getString('email') || 'admin').slice(0, 120),
    )
    $app.save(cfg)

    let aviso = ''
    if (tipo === 'email') {
      aviso =
        'Chave do tipo e-mail e a mais exposta: qualquer pessoa que ja recebeu um e-mail seu tem o endereco. A chave aleatoria e mais segura.'
    }

    return e.json(200, { ok: true, chave: chave, tipo: tipo, aviso: aviso })
  },
  $apis.requireAuth(),
)
