// ============================================================
// APP DO VENDEDOR — API
// ============================================================
// Padrão Aramis: o vendedor abre o app e vê meta, quanto fez, comissão e a
// agenda do dia. Sem isso ele não usa — app de vendedor que só mostra lista de
// pedido é relatório, e relatório ninguém abre de manhã.
//
// DECISÕES QUE VALEM AQUI:
//
// 1) O VENDEDOR SÓ VÊ O QUE É DELE. Pedido de outro vendedor não aparece.
//    Exceção: o admin vê o ranking completo (é o dono, precisa do time todo).
//
// 2) COMISSÃO É CALCULADA NA HORA, não fica gravada no pedido para sempre.
//    Motivo: pedido estornado depois não pode continuar pagando comissão. A
//    origem do cálculo é sempre o pedido atual. `comissao_valor` no pedido
//    guarda o valor CONGELADO no fechamento (para auditoria e para o mês
//    fechado não mudar), e o painel soma o que já foi PAGO em `comissao_paga`
//    para mostrar o saldo real.
//
// 3) META: usa `goals` do mês quando existe; cai para `vendedor_config.meta_mensal`
//    quando não existe. Sem meta cadastrada o app mostra "meta não definida" em
//    vez de uma barra zerada que parece fracasso.
//
// 4) RANKING sem expor valor de venda dos outros para vendedor comum: mostra
//    posição e percentual da meta, nunca o faturamento alheio.

// GET /backend/v1/app/vendedor/painel
routerAdd('GET', '/backend/v1/app/vendedor/painel', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre com sua conta de vendedor.')
  const ehAdmin = e.auth.getString('role') === 'admin'
  const eu = e.auth.id

  const agora = new Date()
  const ano = agora.getFullYear()
  const mes = agora.getMonth() + 1
  const mm = (mes < 10 ? '0' : '') + mes
  const periodo = ano + '-' + mm
  const inicioMes = new Date(ano, mes - 1, 1, 0, 0, 0)
  const inicioIso = inicioMes.toISOString()

  // ---------- config do vendedor ----------
  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('vendedor_config', 'owner = {:o}', { o: eu })
  } catch (_) {
    cfg = null
  }
  const apelido = cfg
    ? cfg.getString('apelido') || e.auth.getString('name')
    : e.auth.getString('name')
  const comissaoPct = cfg ? cfg.getFloat('comissao_pct') || 0 : 0
  const metaVerdePct = cfg ? cfg.getFloat('meta_verde_pct') || 100 : 100

  // ---------- meta do mês ----------
  // procura em goals: primeiro do próprio vendedor, depois a meta da equipe
  let meta = 0
  let metaOrigem = ''
  try {
    const minhas = $app.findRecordsByFilter('goals', 'period = {:p} && owner = {:o}', '', 5, 0, {
      p: periodo,
      o: eu,
    })
    if (minhas.length) {
      meta = minhas[0].getFloat('target_amount') || 0
      metaOrigem = 'individual'
    }
  } catch (_) {}
  if (!meta && cfg) {
    meta = cfg.getFloat('meta_mensal') || 0
    if (meta) metaOrigem = 'config'
  }

  // ---------- pedidos do mês ----------
  // filtro em memória: neste backend filtro com literal de texto é instável
  let todos = []
  try {
    todos = $app.findRecordsByFilter('orders', '', '-placed_at', 3000, 0)
  } catch (_) {
    todos = []
  }

  const ehMeu = function (o) {
    if (ehAdmin) return true
    return o.getString('owner') === eu
  }

  // pedido cancelado/perdido não conta
  const naoConta = function (o) {
    const st = String(o.getString('status') || '').toLowerCase()
    if (st.indexOf('cancel') >= 0) return true
    if (st.indexOf('perdido') >= 0) return true
    if (st.indexOf('estorn') >= 0) return true
    return false
  }

  let vendidoMes = 0
  let pedidosMes = 0
  let pecasMes = 0
  const porDia = {}
  const hojeIso = new Date(ano, mes - 1, agora.getDate()).toISOString().slice(0, 10)
  let vendidoHoje = 0
  let pedidosHoje = 0

  for (let i = 0; i < todos.length; i++) {
    const o = todos[i]
    if (!ehMeu(o)) continue
    if (naoConta(o)) continue
    const quando = o.getString('placed_at') || o.getString('created')
    if (!quando) continue
    if (quando < inicioIso) continue

    const valor = o.getFloat('total') || 0
    vendidoMes += valor
    pedidosMes++
    const dia = quando.slice(0, 10)
    porDia[dia] = (porDia[dia] || 0) + valor
    if (dia === hojeIso) {
      vendidoHoje += valor
      pedidosHoje++
    }
  }

  // peças do mês (uma consulta só para os pedidos do mês)
  try {
    const itens = $app.findRecordsByFilter('order_items', '', '-created', 3000, 0)
    const ordemValida = {}
    for (let i = 0; i < todos.length; i++) {
      const o = todos[i]
      if (!ehMeu(o) || naoConta(o)) continue
      const quando = o.getString('placed_at') || o.getString('created')
      if (quando && quando >= inicioIso) ordemValida[o.id] = true
    }
    for (let i = 0; i < itens.length; i++) {
      if (ordemValida[itens[i].getString('order')]) {
        pecasMes += itens[i].getInt('qty') || 0
      }
    }
  } catch (_) {}

  // ---------- comissão ----------
  const comissaoDevida = Math.round(vendidoMes * (comissaoPct / 100) * 100) / 100
  let comissaoPaga = 0
  try {
    const pagas = $app.findRecordsByFilter('comissao_paga', 'vendedor = {:v}', '', 200, 0, {
      v: eu,
    })
    for (let i = 0; i < pagas.length; i++) {
      comissaoPaga += pagas[i].getFloat('valor') || 0
    }
  } catch (_) {}
  const comissaoSaldo = Math.round((comissaoDevida - comissaoPaga) * 100) / 100

  // ---------- progresso da meta ----------
  const pctMeta = meta > 0 ? Math.round((vendidoMes / meta) * 1000) / 10 : 0
  const falta = meta > 0 ? Math.max(0, Math.round((meta - vendidoMes) * 100) / 100) : 0
  const diasNoMes = new Date(ano, mes, 0).getDate()
  const diasRestantes = diasNoMes - agora.getDate()
  // quanto precisa vender por dia para bater: número que o vendedor usa
  const porDiaNecessario =
    meta > 0 && diasRestantes > 0 ? Math.round((falta / diasRestantes) * 100) / 100 : 0

  // ---------- agenda de hoje ----------
  const tarefas = []
  try {
    const acts = $app.findRecordsByFilter('activities', '', 'due_at', 500, 0)
    const fimHoje = new Date(ano, mes - 1, agora.getDate(), 23, 59, 59).toISOString()
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i]
      if (!ehAdmin && a.getString('owner') !== eu) continue
      if (a.getBool('done')) continue
      const due = a.getString('due_at')
      if (!due || due > fimHoje) continue
      tarefas.push({
        id: a.id,
        tipo: a.getString('type') || '',
        titulo: a.getString('title') || '',
        quando: due,
        atrasada: due < new Date().toISOString(),
        deal: a.getString('deal') || '',
        contact: a.getString('contact') || '',
      })
    }
  } catch (_) {}

  // aproximadamente o funil do vendedor: oportunidades abertas dele
  let dealsAbertos = 0
  let valorFunil = 0
  try {
    const ds = $app.findRecordsByFilter('deals', '', '-value', 1000, 0)
    for (let i = 0; i < ds.length; i++) {
      const d = ds[i]
      if (!ehAdmin && d.getString('owner') !== eu) continue
      const st = d.getString('stage')
      if (st === 'ganho' || st === 'perdido') continue
      dealsAbertos++
      valorFunil += d.getFloat('value') || 0
    }
  } catch (_) {}

  return e.json(200, {
    vendedor: {
      id: eu,
      nome: apelido,
      admin: ehAdmin,
      comissao_pct: comissaoPct,
    },
    periodo: periodo,
    meta: {
      valor: meta,
      origem: metaOrigem || 'nao_definida',
      vendido: Math.round(vendidoMes * 100) / 100,
      percentual: pctMeta,
      falta: falta,
      dias_restantes: diasRestantes,
      por_dia_necessario: porDiaNecessario,
      // cor da barra decidida aqui, não no app: a regra é do negócio
      status:
        meta <= 0
          ? 'sem_meta'
          : pctMeta >= 100
            ? 'batida'
            : pctMeta >= metaVerdePct
              ? 'no_caminho'
              : 'atencao',
    },
    hoje: {
      vendido: Math.round(vendidoHoje * 100) / 100,
      pedidos: pedidosHoje,
      tarefas: tarefas.slice(0, 30),
      tarefas_total: tarefas.length,
      atrasadas: tarefas.filter(function (t) {
        return t.atrasada
      }).length,
    },
    mes: {
      pedidos: pedidosMes,
      pecas: pecasMes,
      ticket_medio: pedidosMes > 0 ? Math.round((vendidoMes / pedidosMes) * 100) / 100 : 0,
      funil_aberto: dealsAbertos,
      funil_valor: Math.round(valorFunil * 100) / 100,
    },
    comissao: {
      percentual: comissaoPct,
      devida: Math.round(comissaoDevida * 100) / 100,
      paga: Math.round(comissaoPaga * 100) / 100,
      saldo: comissaoSaldo,
      // aviso honesto: sem % cadastrado, comissão fica zero
      configurada: comissaoPct > 0,
    },
    por_dia: porDia,
  })
})

// GET /backend/v1/app/vendedor/cliente/{id} — ficha do cliente para atender
// O vendedor precisa saber, ANTES de falar: o que a pessoa comprou, quando,
// tamanho, se é revendedor, quanto já gastou. Sem isso ele pergunta de novo o
// que o cliente já contou, e o cliente sente.
routerAdd('GET', '/backend/v1/app/vendedor/cliente/{id}', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre com sua conta.')
  const id = String(e.request.pathValue('id') || '')
  if (!id) throw new BadRequestError('Informe o cliente.')

  let c = null
  try {
    c = $app.findRecordById('contacts', id)
  } catch (_) {
    throw new NotFoundError('Cliente nao encontrado.')
  }

  // compras: do CRM (loja e app juntos — o cliente não sabe a diferença)
  let compras = []
  let totalGasto = 0
  let ultima = ''
  try {
    const os = $app.findRecordsByFilter('orders', '', '-placed_at', 3000, 0)
    for (let i = 0; i < os.length; i++) {
      const o = os[i]
      if (o.getString('contact') !== id) continue
      const st = String(o.getString('status') || '').toLowerCase()
      if (st.indexOf('cancel') >= 0) continue
      const quando = o.getString('placed_at') || o.getString('created')
      if (!ultima || quando > ultima) ultima = quando
      totalGasto += o.getFloat('total') || 0
      if (compras.length < 20) {
        compras.push({
          code: o.getString('code'),
          quando: quando,
          total: Math.round((o.getFloat('total') || 0) * 100) / 100,
          canal: o.getString('channel'),
          vendedor: o.getString('vendedor_nome') || '',
        })
      }
    }
  } catch (_) {}

  // peças que ele já comprou: é o que o vendedor deve oferecer de novo
  const jaComprou = []
  try {
    const itens = $app.findRecordsByFilter('order_items', '', '-created', 3000, 0)
    const meusPedidos = {}
    const os = $app.findRecordsByFilter('orders', '', '-placed_at', 3000, 0)
    for (let i = 0; i < os.length; i++) {
      if (os[i].getString('contact') === id) meusPedidos[os[i].id] = true
    }
    const vistos = {}
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i]
      if (!meusPedidos[it.getString('order')]) continue
      const pid = it.getString('product')
      if (!pid || vistos[pid]) continue
      vistos[pid] = true
      let prod = null
      try {
        prod = $app.findRecordById('products', pid)
      } catch (_) {}
      if (!prod) continue
      jaComprou.push({
        product_id: pid,
        nome: prod.getString('name'),
        tamanho: it.getString('size') || '',
        preco_hoje: Math.round(prod.getFloat('price') * 100) / 100,
        estoque: prod.getFloat('stock'),
        disponivel: prod.getBool('no_app') && prod.getFloat('stock') > 0,
        image_url: prod.getString('image_url') || null,
      })
    }
  } catch (_) {}

  return e.json(200, {
    cliente: {
      id: c.id,
      nome: c.getString('name'),
      telefone: c.getString('phone'),
      whatsapp: String(c.getString('phone_digits') || '').replace(/^55/, ''),
      email: c.getString('email'),
      cidade: c.getString('city'),
      tipo: c.getString('tipo'),
      kind: c.getString('kind'),
      // RFM: diz em uma palavra se vale ligar
      rfm: c.getString('rfm_segmento') || '',
      rfm_score: c.getString('rfm_score') || '',
      total_gasto: Math.round(totalGasto * 100) / 100,
      qtd_compras: c.getInt('qtd_compras') || compras.length,
      ticket_medio: c.getFloat('ticket_medio') || 0,
      ultima_compra: ultima || c.getString('ultima_compra'),
      dias_sem_comprar: c.getInt('dias_sem_comprar') || 0,
      potencial_revendedor: c.getBool('potencial_revendedor'),
      fonte: c.getString('source') || '',
    },
    compras: compras,
    ja_comprou: jaComprou,
    // o que dizer na primeira frase: o app entrega a deixa pronta
    sugestao:
      compras.length === 0
        ? 'Primeira compra: apresente as pecas de entrada e o tamanho disponivel.'
        : jaComprou.length > 0
          ? 'Ja levou ' +
            jaComprou[0].nome +
            (jaComprou[0].tamanho ? ' (tam ' + jaComprou[0].tamanho + ')' : '') +
            '. Ofereca a reposicao.'
          : 'Cliente recorrente: pergunte como ficou a ultima peca antes de oferecer.',
  })
})

// GET /backend/v1/app/vendedor/ranking — posição do mês
routerAdd('GET', '/backend/v1/app/vendedor/ranking', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre com sua conta.')
  const agora = new Date()
  const periodo =
    agora.getFullYear() + '-' + (agora.getMonth() + 1 < 10 ? '0' : '') + (agora.getMonth() + 1)
  const inicioIso = new Date(agora.getFullYear(), agora.getMonth(), 1).toISOString()

  // vendedores ativos
  let vendedores = []
  try {
    vendedores = $app.findRecordsByFilter('users', '', 'name', 200, 0)
  } catch (_) {
    vendedores = []
  }

  let pedidos = []
  try {
    pedidos = $app.findRecordsByFilter('orders', '', '-placed_at', 3000, 0)
  } catch (_) {}

  const soma = {}
  const qtd = {}
  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const st = String(o.getString('status') || '').toLowerCase()
    if (st.indexOf('cancel') >= 0 || st.indexOf('perdido') >= 0) continue
    const quando = o.getString('placed_at') || o.getString('created')
    if (!quando || quando < inicioIso) continue
    const dono = o.getString('owner')
    if (!dono) continue
    soma[dono] = (soma[dono] || 0) + (o.getFloat('total') || 0)
    qtd[dono] = (qtd[dono] || 0) + 1
  }

  const lista = []
  for (let i = 0; i < vendedores.length; i++) {
    const v = vendedores[i]
    if (v.getString('role') !== 'vendedor' && v.getString('role') !== 'admin') continue
    const total = soma[v.id] || 0
    // meta para calcular o percentual
    let meta = 0
    try {
      const g = $app.findFirstRecordByFilter('goals', 'period = {:p} && owner = {:o}', {
        p: periodo,
        o: v.id,
      })
      meta = g.getFloat('target_amount') || 0
    } catch (_) {}
    lista.push({
      id: v.id,
      nome: v.getString('name'),
      total: Math.round(total * 100) / 100,
      pedidos: qtd[v.id] || 0,
      meta: meta,
      percentual: meta > 0 ? Math.round((total / meta) * 1000) / 10 : 0,
    })
  }
  lista.sort(function (a, b) {
    return b.total - a.total
  })

  const eu = e.auth.id
  const ehAdmin = e.auth.getString('role') === 'admin'
  let minhaPosicao = 0
  for (let i = 0; i < lista.length; i++) {
    if (lista[i].id === eu) minhaPosicao = i + 1
  }

  // vendedor comum NÃO vê o faturamento dos outros: só a própria posição e o
  // percentual da meta. Ver o valor alheio gera atrito e não ajuda a vender.
  const publico = lista.map(function (x, i) {
    return {
      posicao: i + 1,
      nome: ehAdmin || x.id === eu ? x.nome : i + 1 + 'º',
      eu: x.id === eu,
      total: ehAdmin || x.id === eu ? x.total : null,
      percentual: x.percentual,
      pedidos: ehAdmin || x.id === eu ? x.pedidos : null,
    }
  })

  return e.json(200, {
    periodo: periodo,
    minha_posicao: minhaPosicao,
    total_vendedores: lista.length,
    ranking: publico,
    admin: ehAdmin,
  })
})

// POST /backend/v1/app/vendedor/comissao/pagar (admin) — registra baixa
routerAdd('POST', '/backend/v1/app/vendedor/comissao/pagar', (e) => {
  if (!e.auth) throw new UnauthorizedError('Entre com sua conta.')
  if (e.auth.getString('role') !== 'admin')
    throw new ForbiddenError('Apenas o administrador baixa comissao.')

  const body = e.requestInfo().body || {}
  const vendedorId = String(body.vendedor || '')
  const periodo = String(body.periodo || '')
  const valor = Number(body.valor) || 0
  if (!vendedorId) throw new BadRequestError('Informe o vendedor.')
  if (!periodo) throw new BadRequestError('Informe o periodo (AAAA-MM).')
  if (!(valor > 0)) throw new BadRequestError('Informe um valor maior que zero.')

  let v = null
  try {
    v = $app.findRecordById('users', vendedorId)
  } catch (_) {
    throw new BadRequestError('Vendedor nao encontrado.')
  }

  const col = $app.findCollectionByNameOrId('comissao_paga')
  const r = new Record(col)
  r.set('vendedor', vendedorId)
  r.set('periodo', periodo)
  r.set('valor', Math.round(valor * 100) / 100)
  r.set('pago_em', new DateTime().string())
  r.set('registrado_por', e.auth.id)
  if (body.observacao) r.set('observacao', String(body.observacao).slice(0, 300))
  $app.save(r)

  return e.json(201, { ok: true, id: r.id })
})
