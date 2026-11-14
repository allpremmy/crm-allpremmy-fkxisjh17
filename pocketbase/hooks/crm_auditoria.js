// GET /backend/v1/crm/auditoria — confere os dados importados, com numero.
//
// Depois do import (154 contatos + 336 pedidos), esta rota responde:
//   - quantos contatos e pedidos existem de fato no CRM
//   - faturamento total, ticket medio, periodo coberto
//   - distribuicao por canal, status e vendedor
//   - quantos pedidos tem valor zero ou data invalida (erro de import)
//   - amostra de 5 pedidos para conferencia manual
//
// Acesso por segredo (PROBE_KEY). Somente leitura.
routerAdd('GET', '/backend/v1/crm/auditoria', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const out = { etapa: 'ok' }

  // ---- contatos ----
  let contatos = []
  try {
    contatos = $app.findRecordsByFilter('contacts', '', '-created', 5000, 0)
  } catch (_) {}

  let comTiny = 0
  let comTelefone = 0
  let comEmail = 0
  let juridica = 0
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (c.getString('tiny_id')) comTiny++
    if (c.getString('phone') || c.getString('celular')) comTelefone++
    if (c.getString('email')) comEmail++
    if (c.getString('kind') === 'loja_revenda') juridica++
  }
  out.contatos = {
    total: contatos.length,
    com_tiny_id: comTiny,
    com_telefone: comTelefone,
    com_email: comEmail,
    pessoa_juridica: juridica,
  }

  // ---- pedidos ----
  let pedidos = []
  try {
    pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 5000, 0)
  } catch (_) {}

  let soma = 0
  let comValor = 0
  let semValor = 0
  let semData = 0
  let semContato = 0
  let maisAntigo = ''
  let maisNovo = ''
  const porCanal = {}
  const porStatus = {}
  const porVendedor = {}
  const porMes = {}

  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const v = o.getFloat('total') || 0
    soma += v
    if (v > 0) comValor++
    else semValor++
    if (!o.getString('contact')) semContato++

    const dt = String(o.getString('placed_at') || '').slice(0, 10)
    if (!dt || dt === '0000-00-00') semData++
    else {
      if (!maisAntigo || dt < maisAntigo) maisAntigo = dt
      if (!maisNovo || dt > maisNovo) maisNovo = dt
      const mes = dt.slice(0, 7)
      porMes[mes] = (porMes[mes] || 0) + v
    }

    const canal = o.getString('channel') || 'sem_canal'
    porCanal[canal] = (porCanal[canal] || 0) + 1
    const st = o.getString('status') || 'sem_status'
    porStatus[st] = (porStatus[st] || 0) + 1
    const vend = o.getString('vendedor_nome') || 'sem_vendedor'
    porVendedor[vend] = (porVendedor[vend] || 0) + 1
  }

  out.pedidos = {
    total: pedidos.length,
    faturamento_total: Math.round(soma * 100) / 100,
    ticket_medio: pedidos.length ? Math.round((soma / pedidos.length) * 100) / 100 : 0,
    com_valor: comValor,
    sem_valor: semValor,
    sem_data: semData,
    sem_contato: semContato,
    periodo: { de: maisAntigo, ate: maisNovo },
    por_canal: porCanal,
    por_status: porStatus,
    por_vendedor: porVendedor,
    por_mes: porMes,
  }

  // ---- amostra para conferencia ----
  const amostra = []
  for (let i = 0; i < pedidos.length && amostra.length < 5; i++) {
    const o = pedidos[i]
    amostra.push({
      numero: o.getString('numero_tiny'),
      total: o.getFloat('total'),
      status: o.getString('status'),
      canal: o.getString('channel'),
      data: String(o.getString('placed_at') || '').slice(0, 10),
      vendedor: o.getString('vendedor_nome'),
      segmento: o.getString('segmento'),
    })
  }
  out.amostra = amostra

  // ---- qualidade dos contatos por origem ----
  let doWhats = 0
  let doTiny = 0
  let whatsComFone = 0
  let whatsSemFone = 0
  let nomeSuspeito = 0
  const amostraContatos = []
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    const temTiny = !!c.getString('tiny_id')
    const fone = c.getString('phone') || c.getString('celular')
    const nome = String(c.getString('name') || '')
    if (temTiny) doTiny++
    else {
      doWhats++
      if (fone) whatsComFone++
      else whatsSemFone++
    }
    // nome que e so numero ou muito curto indica import ruim
    if (!nome || nome.length < 3 || /^[0-9+()\s-]+$/.test(nome)) nomeSuspeito++
    if (amostraContatos.length < 6 && !temTiny) {
      amostraContatos.push({
        nome: nome.slice(0, 34),
        fone: String(fone || '').slice(0, 22),
        kind: c.getString('kind'),
        source: c.getString('source'),
      })
    }
  }
  out.contatos_origem = {
    do_tiny: doTiny,
    do_whatsapp: doWhats,
    whats_com_telefone: whatsComFone,
    whats_sem_telefone: whatsSemFone,
    nome_suspeito: nomeSuspeito,
    amostra_whatsapp: amostraContatos,
  }

  return e.json(200, out)
})
