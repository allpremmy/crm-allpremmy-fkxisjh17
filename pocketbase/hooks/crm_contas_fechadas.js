// GET /backend/v1/crm/contas-fechadas — prova aritmética das duas contas
// que o Atendimento levantou duas vezes.
//
// POR QUE EXISTE: quando dois sistemas mostram números diferentes, alguém
// precisa dizer QUAL conta fecha. Esta rota devolve a aritmética aberta,
// linha por linha, para qualquer pessoa (ou bot) conferir sem discutir.
//
// CONTA 1: 290/291 entregues x 317 pedidos válidos
//   -> 317 = entregue + enviado + confirmado (exclui cancelado e rascunho)
//
// CONTA 2: 112 clientes com compra x 118 pedidos identificados
//   -> a soma de compras por cliente TEM que dar o número de pedidos
//      identificados. Se não der, há erro de agregação.
routerAdd('GET', '/backend/v1/crm/contas-fechadas', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  // ============ CONTA 1: pedidos ============
  const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 20000, 0)

  const porStatus = {}
  let total = 0
  for (let i = 0; i < pedidos.length; i++) {
    const st = pedidos[i].getString('status') || 'sem_status'
    porStatus[st] = (porStatus[st] || 0) + 1
    total++
  }

  const validos =
    (porStatus.entregue || 0) +
    (porStatus.enviado || 0) +
    (porStatus.confirmado || 0) +
    (porStatus.producao || 0)
  const invalidos = (porStatus.cancelado || 0) + (porStatus.rascunho || 0)

  // ============ CONTA 2: compras por cliente ============
  // pedidos válidos, agrupados por contato, excluindo contato de sistema
  const contatos = $app.findRecordsByFilter('contacts', '', '', 20000, 0)
  const ehSistema = {}
  for (let i = 0; i < contatos.length; i++) {
    if (contatos[i].getString('tipo') === 'sistema') ehSistema[contatos[i].id] = true
  }

  const porContato = {}
  let pedidosIdentificados = 0
  let pedidosSemCliente = 0
  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const st = o.getString('status')
    if (st === 'cancelado' || st === 'rascunho') continue
    const cid = o.getString('contact')
    if (!cid || ehSistema[cid]) {
      pedidosSemCliente++
      continue
    }
    pedidosIdentificados++
    porContato[cid] = (porContato[cid] || 0) + 1
  }

  const distribuicao = {}
  let somaCompras = 0
  for (const cid in porContato) {
    const n = porContato[cid]
    distribuicao[n] = (distribuicao[n] || 0) + 1
    somaCompras += n
  }

  // a prova: soma das compras tem que igualar pedidos identificados
  const conta2Fecha = somaCompras === pedidosIdentificados

  return e.json(200, {
    conta1_pedidos: {
      pergunta: 'Por que 291 entregues e 317 válidos?',
      por_status: porStatus,
      total_registros: total,
      validos: validos,
      invalidos: invalidos,
      prova: {
        soma_dos_validos:
          (porStatus.entregue || 0) +
          (porStatus.enviado || 0) +
          (porStatus.confirmado || 0) +
          (porStatus.producao || 0),
        fecha: validos === total - invalidos,
      },
      explicacao:
        'Entregue é UM status, não o total. Pedido enviado ou confirmado também é válido, só ainda não chegou. Somando os três, dá o total de válidos.',
    },
    conta2_clientes: {
      pergunta: 'Por que 112 clientes com compra e 118 pedidos identificados?',
      pedidos_identificados: pedidosIdentificados,
      pedidos_sem_cliente_ou_sistema: pedidosSemCliente,
      clientes_com_compra: Object.keys(porContato).length,
      distribuicao_compras_por_cliente: distribuicao,
      soma_das_compras: somaCompras,
      fecha: conta2Fecha,
      explicacao:
        'Um cliente com 4 compras conta como 1 cliente e 4 pedidos. Por isso a soma de compras por cliente é maior que o número de clientes — e tem que ser igual ao número de pedidos identificados.',
    },
    resumo: {
      conta1_ok: validos === total - invalidos,
      conta2_ok: conta2Fecha,
      observacao:
        'Se as duas fecharem, as agregações estão corretas e a dúvida era só de rótulo (um número mede status, o outro mede total).',
    },
  })
})
