// GET /backend/v1/crm/auditoria-ticket — apura o ticket medio linha por linha.
//
// MOTIVO: o dono disse que o ticket do painel nao bate. O painel mostra 172,87
// e eu informei 168,89 antes. A diferenca vem de QUAIS pedidos entram na conta:
//   56.746,94 / 336 pedidos = 168,89  (inclui cancelado)
//   54.800,67 / 317 pedidos = 172,87  (exclui cancelado)
// Os dois calculos estao certos; o rotulo e que estava ambiguo.
//
// Esta rota devolve a conta aberta para conferir contra o Tiny:
//   soma por status, quantidade por status, ticket por criterio,
//   pedidos com valor zero, pedidos com valor absurdo, duplicados.
routerAdd('GET', '/backend/v1/crm/auditoria-ticket', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  if (!esperado || k !== esperado) throw new ForbiddenError('Sem acesso.')

  const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 20000, 0)

  const porStatus = {}
  const ticketPorStatus = {}
  let somaTodos = 0
  let somaValidos = 0
  let qtdValidos = 0
  let qtdComValor = 0
  let somaSemCancelado = 0
  let qtdSemCancelado = 0
  const zerados = []
  const duplicados = {}
  const valores = []

  for (let i = 0; i < pedidos.length; i++) {
    const o = pedidos[i]
    const st = o.getString('status') || 'sem_status'
    const v = o.getFloat('total') || 0
    const num = o.getString('numero_tiny')

    if (!porStatus[st]) porStatus[st] = { qtd: 0, soma: 0 }
    porStatus[st].qtd++
    porStatus[st].soma = Math.round((porStatus[st].soma + v) * 100) / 100

    somaTodos += v
    if (v > 0) qtdComValor++
    else if (num) zerados.push(num)

    if (st !== 'cancelado' && st !== 'rascunho') {
      somaValidos += v
      qtdValidos++
      valores.push(v)
    }
    if (st !== 'cancelado') {
      somaSemCancelado += v
      qtdSemCancelado++
    }
    if (num) duplicados[num] = (duplicados[num] || 0) + 1
  }

  // mediana e faixas, para detectar valor absurdo
  valores.sort(function (a, b) {
    return a - b
  })
  const mediana = valores.length
    ? valores.length % 2
      ? valores[(valores.length - 1) / 2]
      : (valores[valores.length / 2 - 1] + valores[valores.length / 2]) / 2
    : 0
  const p90 = valores.length ? valores[Math.floor(valores.length * 0.9)] : 0
  const acima1000 = []
  for (let i = 0; i < valores.length; i++) if (valores[i] > 1000) acima1000.push(valores[i])

  let numsDup = 0
  for (const n in duplicados) if (duplicados[n] > 1) numsDup++

  // quais pedidos entram em cada criterio, para o dono conferir no Tiny
  const amostra = []
  for (let i = 0; i < pedidos.length && amostra.length < 10; i++) {
    const o = pedidos[i]
    amostra.push({
      numero: o.getString('numero_tiny'),
      total: o.getFloat('total'),
      status: o.getString('status'),
      data: String(o.getString('placed_at') || '').slice(0, 10),
    })
  }

  return e.json(200, {
    total_registros: pedidos.length,
    por_status: porStatus,
    criterios: {
      todos_os_pedidos: {
        soma: Math.round(somaTodos * 100) / 100,
        qtd: pedidos.length,
        ticket: pedidos.length ? Math.round((somaTodos / pedidos.length) * 100) / 100 : 0,
      },
      sem_cancelado: {
        soma: Math.round(somaSemCancelado * 100) / 100,
        qtd: qtdSemCancelado,
        ticket: qtdSemCancelado ? Math.round((somaSemCancelado / qtdSemCancelado) * 100) / 100 : 0,
      },
      validos: {
        soma: Math.round(somaValidos * 100) / 100,
        qtd: qtdValidos,
        ticket: qtdValidos ? Math.round((somaValidos / qtdValidos) * 100) / 100 : 0,
      },
    },
    distribuicao: {
      mediana: Math.round(mediana * 100) / 100,
      p90: p90,
      minimo: valores.length ? valores[0] : 0,
      maximo: valores.length ? valores[valores.length - 1] : 0,
      acima_de_1000: acima1000.slice(0, 20),
    },
    qualidade: {
      pedidos_com_valor_zero: zerados.length,
      numeros_zerados: zerados.slice(0, 20),
      numeros_duplicados: numsDup,
    },
    amostra: amostra,
  })
})
