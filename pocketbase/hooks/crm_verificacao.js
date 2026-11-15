// GET /backend/v1/crm/verificacao — confere o estado de pagamento, frete e
// publicacao do catalogo, SEM expor o token.
//
// POR QUE EXISTE: eu afirmei que "o token do Mercado Pago nao esta configurado"
// e que "o frete e tabela de faixas". O Thanos contestou. Esta rota responde a
// pergunta com dado, e nunca devolve o token (so os 4 ultimos caracteres).
//
// Acesso por PROBE_KEY ou admin.
routerAdd('GET', '/backend/v1/crm/verificacao', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const out = {}

  // ---------- 1) Mercado Pago ----------
  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('payment_settings', 'id != ""', {})
  } catch (_) {
    cfg = null
  }
  const token = cfg ? String(cfg.getString('mp_access_token') || '') : ''
  const segredo = $secrets.get('MERCADO_PAGO_ACCESS_TOKEN') || ''
  const efetivo = token || segredo

  out.mercadopago = {
    configurado: !!efetivo,
    origem: token ? 'crm (tela Pagamentos)' : segredo ? 'segredo do sistema' : 'nenhuma',
    ambiente:
      efetivo.indexOf('APP_USR') === 0
        ? 'producao'
        : efetivo.indexOf('TEST') === 0
          ? 'teste'
          : 'desconhecido',
    final_do_token: efetivo ? '...' + efetivo.slice(-4) : '',
    pix_ativo: cfg ? cfg.getBool('mp_pix_ativo') : null,
    cartao_ativo: cfg ? cfg.getBool('mp_cartao_ativo') : null,
    parcelas_max: cfg ? cfg.getInt('mp_parcelas_max') : null,
    atualizado_em: cfg ? String(cfg.getString('mp_updated_at')).slice(0, 19) : '',
    atualizado_por: cfg ? cfg.getString('mp_updated_by') : '',
    observacao:
      'Token nunca e exibido. Se "configurado" for true, POST /app/pagar consegue gerar Pix.',
  }

  // ---------- 2) frete ----------
  let shipping = null
  try {
    shipping = $app.findFirstRecordByFilter('shipping_settings', 'id != ""', {})
  } catch (_) {
    shipping = null
  }
  out.frete = {
    provedor: shipping ? shipping.getString('provedor') || 'tabela' : 'nao configurado',
    ativo: shipping ? shipping.getBool('ativo') : null,
    tem_token: shipping ? !!shipping.getString('token') : false,
    cep_origem: shipping ? shipping.getString('cep_origem') : '',
    frete_gratis_acima: shipping ? shipping.getFloat('frete_gratis_acima') || 0 : 0,
    observacao:
      'provedor = superfrete ou melhor_envio significa cotacao ao vivo. "tabela" e o plano B por faixa de CEP.',
  }

  // ---------- 3) catalogo publicado ----------
  let publicados = 0
  let total = 0
  try {
    const prods = $app.findRecordsByFilter('products', '', '-stock', 20000, 0)
    for (let i = 0; i < prods.length; i++) {
      total++
      if (prods[i].getBool('no_app')) publicados++
    }
  } catch (_) {}
  out.catalogo = {
    total: total,
    publicados_no_app: publicados,
    pct: total > 0 ? Math.round((publicados / total) * 1000) / 10 : 0,
    observacao: 'O app mostra apenas produto com no_app = true.',
  }

  // ---------- 4) lojas e retirada ----------
  const lojas = []
  try {
    const recs = $app.findRecordsByFilter('store_units', '', 'nome', 50, 0)
    for (let i = 0; i < recs.length; i++) {
      const l = recs[i]
      lojas.push({
        nome: l.getString('nome'),
        cep: l.getString('cep'),
        retirada: l.getBool('retirada'),
        ativa: l.getBool('ativa'),
        horario: l.getString('horario'),
      })
    }
  } catch (_) {}
  out.lojas = lojas

  return e.json(200, out)
})
