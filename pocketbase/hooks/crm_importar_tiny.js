// POST /backend/v1/crm/importar-tiny — traz contatos e pedidos do Tiny para o CRM.
//
// POR QUE: o CRM estava com contacts/orders vazios. Sem historico nao existe
// RFM, cashback, campanha, painel nem relatorio — tudo depende de venda real.
// O Tiny tem 154 contatos e 336 pedidos (medido 14/11/2026).
//
// REGRAS:
//   - SOMENTE LEITURA no Tiny. Nada e escrito la.
//   - dedupe por tiny_id: rodar duas vezes nao duplica.
//   - pedido de teste/cancelado entra com situacao propria, nao e descartado
//     (descartar esconde o numero real de cancelamentos).
//   - teto de paginas por execucao, por causa do limite de 30 leituras/min.
//
// Uso: POST ?k=PROBE_KEY { "pedidos": true, "contatos": true, "dias": 730 }
routerAdd('POST', '/backend/v1/crm/importar-tiny', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const importarPedidos = body.pedidos !== false
  const importarContatos = body.contatos !== false
  const dias = parseInt(body.dias, 10) || 730
  const MAX_PAGINAS = parseInt(body.max_paginas, 10) || 12

  // ---- token ----
  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { ok: false, motivo: 'Tiny nao autorizado.' })
  }

  let token = authRec.getString('access_token')
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  const exp = authRec.getDateTime('expires_at')
  if (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000) {
    try {
      const r = $http.send({
        url: 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token',
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body:
          'grant_type=refresh_token&client_id=' +
          encodeURIComponent(clientId) +
          '&client_secret=' +
          encodeURIComponent(clientSecret) +
          '&refresh_token=' +
          encodeURIComponent(authRec.getString('refresh_token')),
        timeout: 30,
      })
      let rd = r.json
      if (!rd && r.body) {
        const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
        rd = JSON.parse(txt)
      }
      if (rd && rd.access_token) {
        token = String(rd.access_token)
        const exp2 = parseInt(rd.expires_in, 10) || 14400
        authRec.set('access_token', token.slice(0, 4000))
        if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
        authRec.set(
          'expires_at',
          new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
        )
        $app.save(authRec)
      }
    } catch (_) {}
  }

  const ler = function (caminho) {
    const res = $http.send({
      url: 'https://api.tiny.com.br/public-api/v3' + caminho,
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 60,
    })
    let d = res.json
    if (!d && res.body) {
      try {
        const txt =
          typeof res.body === 'string' ? res.body : new TextDecoder('utf-8').decode(res.body)
        d = JSON.parse(txt)
      } catch (_) {
        d = null
      }
    }
    return { status: res.status !== undefined ? res.status : res.statusCode, d: d }
  }

  const out = { ok: true, contatos: null, pedidos: null, erros: [] }

  // =====================================================================
  // CONTATOS
  // =====================================================================
  if (importarContatos) {
    let criados = 0
    let atualizados = 0
    let lidos = 0
    let paginas = 0
    let offset = 0

    // mapa de contatos ja existentes por tiny_id
    const existentes = {}
    try {
      const todos = $app.findRecordsByFilter('contacts', '', '', 5000, 0)
      for (let i = 0; i < todos.length; i++) {
        const t = todos[i].getString('tiny_id')
        if (t) existentes[t] = todos[i]
      }
    } catch (_) {}

    while (paginas < MAX_PAGINAS) {
      const r = ler('/contatos?limit=100&offset=' + offset)
      if (r.status !== 200 || !r.d || !Array.isArray(r.d.itens)) {
        if (r.status !== 200) {
          out.erros.push('contatos HTTP ' + r.status)
          break
        }
        break
      }
      const itens = r.d.itens
      if (!itens.length) break

      for (let i = 0; i < itens.length; i++) {
        const c = itens[i]
        const tid = String(c.id)
        lidos++
        try {
          const rec = existentes[tid] || new Record($app.findCollectionByNameOrId('contacts'))
          const ehNovo = !existentes[tid]
          rec.set('name', String(c.nome || c.fantasia || 'Contato ' + tid).slice(0, 120))
          rec.set('tiny_id', tid)
          if (c.codigo) rec.set('tiny_codigo', String(c.codigo).slice(0, 30))
          if (c.cpfCnpj) rec.set('doc', String(c.cpfCnpj).slice(0, 30))
          if (c.tipoPessoa) rec.set('tipo_pessoa', String(c.tipoPessoa).slice(0, 20))
          const fone = c.celular || c.telefone || ''
          if (fone) {
            rec.set('phone', String(fone).slice(0, 30))
            rec.set('celular', String(fone).slice(0, 30))
            const dig = String(fone).replace(/\D/g, '')
            if (dig) rec.set('phone_digits', dig)
          }
          if (c.email) rec.set('email', String(c.email))
          // 'J' = juridica (revenda), 'F' = fisica
          rec.set(
            'kind',
            String(c.tipoPessoa || '').toUpperCase() === 'J' ? 'loja_revenda' : 'pessoa_fisica',
          )
          rec.set('source', 'atacado')
          $app.save(rec)
          existentes[tid] = rec
          if (ehNovo) criados++
          else atualizados++
        } catch (err) {
          out.erros.push('contato ' + tid + ': ' + String(err).slice(0, 90))
        }
      }
      offset += itens.length
      paginas++
      if (itens.length < 100) break
    }
    out.contatos = { lidos: lidos, criados: criados, atualizados: atualizados, paginas: paginas }
  }

  // =====================================================================
  // PEDIDOS
  // =====================================================================
  if (importarPedidos) {
    let criados = 0
    let atualizados = 0
    let lidos = 0
    let paginas = 0
    let offset = 0
    let comCliente = 0
    let semCliente = 0

    const dataInicial = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10)

    const existentes = {}
    try {
      const todos = $app.findRecordsByFilter('orders', '', '', 5000, 0)
      for (let i = 0; i < todos.length; i++) {
        const t = todos[i].getString('tiny_id')
        if (t) existentes[t] = todos[i]
      }
    } catch (_) {}

    // mapa de contatos por tiny_id (para ligar pedido -> contato)
    const contatosPorTiny = {}
    try {
      const todos = $app.findRecordsByFilter('contacts', '', '', 5000, 0)
      for (let i = 0; i < todos.length; i++) {
        const t = todos[i].getString('tiny_id')
        if (t) contatosPorTiny[t] = todos[i]
      }
    } catch (_) {}

    while (paginas < MAX_PAGINAS) {
      // O Tiny recusa dataInicial em YYYY-MM-DD (HTTP 400). Formato aceito:
      // DD/MM/YYYY. Se falhar, cai para a consulta sem filtro de data.
      const dataBR =
        dataInicial.slice(8, 10) + '/' + dataInicial.slice(5, 7) + '/' + dataInicial.slice(0, 4)
      let r = ler(
        '/pedidos?limit=100&offset=' + offset + '&dataInicial=' + encodeURIComponent(dataBR),
      )
      if (r.status !== 200) {
        out.erros.push('pedidos com data HTTP ' + r.status + ' (tentando sem filtro)')
        r = ler('/pedidos?limit=100&offset=' + offset)
      }
      if (r.status !== 200 || !r.d || !Array.isArray(r.d.itens)) {
        if (r.status !== 200) {
          out.erros.push('pedidos HTTP ' + r.status)
          break
        }
        break
      }
      const itens = r.d.itens
      if (!itens.length) break

      for (let i = 0; i < itens.length; i++) {
        const p = itens[i]
        const tid = String(p.id)
        lidos++
        try {
          // liga ao contato pelo id do cliente no Tiny
          const cid = p.cliente && p.cliente.id ? String(p.cliente.id) : ''
          let contato = cid ? contatosPorTiny[cid] : null
          if (!contato) {
            semCliente++
            continue // pedido sem contato nao entra: orders.contact e obrigatorio
          }
          comCliente++

          const rec = existentes[tid] || new Record($app.findCollectionByNameOrId('orders'))
          const ehNovo = !existentes[tid]
          rec.set('tiny_id', tid)
          rec.set('numero_tiny', String(p.numeroPedido || '').slice(0, 30))
          rec.set('contact', contato.id)
          rec.set('placed_at', String(p.dataCriacao || '').slice(0, 10) + ' 00:00:00.000Z')
          rec.set('total', Number(p.valor) || 0)
          rec.set('valor_produtos', Number(p.valor) || 0)
          rec.set('situacao_tiny', Number(p.situacao) || 0)

          const sit = String(p.situacao)
          const mapaSit = {
            2: 'cancelado',
            6: 'entregue',
            5: 'enviado',
            1: 'confirmado',
            3: 'confirmado',
            4: 'producao',
            7: 'producao',
            0: 'rascunho',
          }
          rec.set('status', mapaSit[sit] || 'rascunho')

          // canal: usa a origem do pedido quando existir
          const origem = String(
            (p.origemPedido && (p.origemPedido.nome || p.origemPedido.descricao)) ||
              (p.ecommerce && p.ecommerce.nome) ||
              '',
          ).toLowerCase()
          let canal = 'loja'
          if (origem.indexOf('whats') >= 0) canal = 'whatsapp'
          else if (origem.indexOf('insta') >= 0) canal = 'instagram'
          else if (
            origem.indexOf('site') >= 0 ||
            origem.indexOf('ecommerce') >= 0 ||
            origem.indexOf('loja virtual') >= 0
          )
            canal = 'site'
          rec.set('channel', canal)
          if (origem) rec.set('origem_pedido', origem.slice(0, 60))

          if (p.vendedor && p.vendedor.nome) {
            rec.set('vendedor_nome', String(p.vendedor.nome).slice(0, 120))
          }
          rec.set(
            'segmento',
            String(p.cliente && p.cliente.tipoPessoa).toUpperCase() === 'J' ? 'atacado' : 'varejo',
          )
          rec.set('status_financeiro', 'pendente')

          $app.save(rec)
          existentes[tid] = rec
          if (ehNovo) criados++
          else atualizados++
        } catch (err) {
          out.erros.push('pedido ' + tid + ': ' + String(err).slice(0, 90))
        }
      }
      offset += itens.length
      paginas++
      if (itens.length < 100) break
    }
    out.pedidos = {
      lidos: lidos,
      criados: criados,
      atualizados: atualizados,
      com_cliente: comCliente,
      sem_cliente: semCliente,
      paginas: paginas,
      desde: dataInicial,
    }
  }

  try {
    $app.logger().info('import tiny crm', 'resumo', JSON.stringify(out).slice(0, 500))
  } catch (_) {}

  return e.json(200, out)
})
