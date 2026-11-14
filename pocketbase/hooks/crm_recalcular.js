// POST /backend/v1/crm/recalcular — calcula RFM, agregados do cliente,
// recebiveis e cashback a partir dos pedidos REAIS do CRM.
//
// Roda sobre o que ja foi importado do Tiny (154 contatos, 336 pedidos).
// Nao chama o Tiny. Nao inventa dado: so agrega o que existe.
//
// O que calcula:
//   1. por contato: primeira/ultima compra, total gasto, qtd compras,
//      ticket medio, dias sem comprar, categorias compradas
//   2. RFM: nota 1-5 em R, F e M por quintil da propria base + segmento
//      (campeao, fiel, em risco, hibernando, perdido, novo)
//   3. recebiveis: um titulo por pedido entregue/enviado sem recebivel ainda
//   4. cashback: 2% do pedido para cliente que comprou (teto R$50, validade 90d)
//
// Regras aprovadas pelo dono (14/11/2026):
//   - pedido sem origem no Tiny = loja fisica
//   - margem 30-40%
//   - cashback 2% com travas
//
// Acesso: admin ou PROBE_KEY. Idempotente: rodar de novo nao duplica.
routerAdd('POST', '/backend/v1/crm/recalcular', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const fazerRfm = body.rfm !== false
  const fazerRecebiveis = body.recebiveis !== false
  const fazerCashback = body.cashback !== false

  const CASHBACK_PCT = 2
  const CASHBACK_TETO = 50
  const CASHBACK_DIAS = 90

  const out = { ok: true, rfm: null, recebiveis: null, cashback: null, erros: [] }
  const agora = new Date()

  // =====================================================================
  // 1+2) RFM por contato
  // =====================================================================
  if (fazerRfm) {
    const contatos = $app.findRecordsByFilter('contacts', '', '', 5000, 0)
    const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 5000, 0)

    // agrega pedidos por contato (ignora cancelado)
    const porContato = {}
    for (let i = 0; i < pedidos.length; i++) {
      const o = pedidos[i]
      if (o.getString('status') === 'cancelado') continue
      const cid = o.getString('contact')
      if (!cid) continue
      const dt = String(o.getString('placed_at') || '').slice(0, 10)
      const v = o.getFloat('total') || 0
      if (!porContato[cid]) {
        porContato[cid] = { qtd: 0, total: 0, primeira: '', ultima: '', categorias: {} }
      }
      const a = porContato[cid]
      a.qtd++
      a.total += v
      if (dt) {
        if (!a.primeira || dt < a.primeira) a.primeira = dt
        if (!a.ultima || dt > a.ultima) a.ultima = dt
      }
    }

    // arrays para os quintis
    const valoresR = []
    const valoresF = []
    const valoresM = []
    for (const cid in porContato) {
      const a = porContato[cid]
      if (a.ultima) {
        const dias = Math.max(
          0,
          Math.round((agora.getTime() - new Date(a.ultima + 'T00:00:00').getTime()) / 86400000),
        )
        valoresR.push(dias)
      }
      valoresF.push(a.qtd)
      valoresM.push(a.total)
    }

    const quintil = function (arr, valor, inverter) {
      // devolve 1..5 comparando com os quintis da propria base
      if (!arr.length) return 3
      const ord = arr.slice().sort(function (x, y) {
        return x - y
      })
      let pos = 0
      for (let i = 0; i < ord.length; i++) if (ord[i] <= valor) pos = i
      const pct = ord.length > 1 ? pos / (ord.length - 1) : 1
      let nota = Math.min(5, Math.max(1, Math.ceil((1 - pct) * 5)))
      // para R (recencia), MENOS dias e melhor: inverte a escala
      if (inverter) nota = 6 - nota
      return Math.min(5, Math.max(1, nota))
    }

    let atualizados = 0
    const segmentos = {}
    for (let i = 0; i < contatos.length; i++) {
      const c = contatos[i]
      const a = porContato[c.id]
      try {
        if (!a) {
          c.set('qtd_compras', 0)
          c.set('total_gasto', 0)
          c.set('nunca_voltou', false)
          c.set('rfm_segmento', 'sem_compra')
          $app.save(c)
          segmentos['sem_compra'] = (segmentos['sem_compra'] || 0) + 1
          atualizados++
          continue
        }

        const diasSem =
          a.ultima && a.ultima !== '0000-00-00'
            ? Math.max(
                0,
                Math.round(
                  (agora.getTime() - new Date(a.ultima + 'T00:00:00').getTime()) / 86400000,
                ),
              )
            : 0

        c.set('qtd_compras', a.qtd)
        c.set('total_gasto', Math.round(a.total * 100) / 100)
        c.set('ticket_medio', Math.round((a.total / a.qtd) * 100) / 100)
        c.set('primeira_compra', a.primeira ? a.primeira + ' 00:00:00.000Z' : '')
        c.set('ultima_compra', a.ultima ? a.ultima + ' 00:00:00.000Z' : '')
        c.set('dias_sem_comprar', diasSem)
        c.set('nunca_voltou', a.qtd === 1)

        // RFM
        const R = quintil(valoresR, diasSem, true)
        const F = quintil(valoresF, a.qtd, false)
        const M = quintil(valoresM, a.total, false)
        c.set('rfm_r', R)
        c.set('rfm_f', F)
        c.set('rfm_m', M)
        c.set('rfm_score', String(R) + String(F) + String(M))

        // segmento classico por R e F
        let seg = 'novo'
        if (R >= 4 && F >= 4 && M >= 4) seg = 'campeao'
        else if (R >= 4 && F >= 3) seg = 'fiel'
        else if (R >= 3 && F >= 2) seg = 'potencial'
        else if (R <= 2 && F >= 3) seg = 'em_risco'
        else if (R <= 2 && F <= 2) seg = 'hibernando'
        else if (R <= 1) seg = 'perdido'
        c.set('rfm_segmento', seg)
        segmentos[seg] = (segmentos[seg] || 0) + 1

        c.set('rfm_atualizado_em', new DateTime().string())
        $app.save(c)
        atualizados++
      } catch (err) {
        out.erros.push('contato ' + c.id + ': ' + String(err).slice(0, 80))
      }
    }
    out.rfm = { contatos_processados: atualizados, segmentos: segmentos }
  }

  // =====================================================================
  // 3) Recebiveis a partir dos pedidos entregues/enviados
  // =====================================================================
  if (fazerRecebiveis) {
    let criados = 0
    let jaExistiam = 0
    const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 5000, 0)

    const existentes = {}
    try {
      const recs = $app.findRecordsByFilter('receivables', '', '', 5000, 0)
      for (let i = 0; i < recs.length; i++) {
        const oid = recs[i].getString('order_id')
        if (oid) existentes[oid] = recs[i]
      }
    } catch (_) {}

    const col = $app.findCollectionByNameOrId('receivables')
    for (let i = 0; i < pedidos.length; i++) {
      const o = pedidos[i]
      const st = o.getString('status')
      if (st === 'cancelado' || st === 'rascunho') continue
      if (existentes[o.id]) {
        jaExistiam++
        continue
      }
      try {
        const r = new Record(col)
        r.set('order_id', o.id)
        r.set('contact_id', o.getString('contact'))
        r.set('cliente_nome', 'Pedido ' + o.getString('numero_tiny'))
        r.set('segmento', o.getString('segmento') || 'varejo')
        r.set('parcela', 1)
        r.set('total_parcelas', 1)
        r.set('valor', o.getFloat('total') || 0)
        r.set('taxa_valor', 0)
        const dt =
          String(o.getString('placed_at') || '').slice(0, 10) || agora.toISOString().slice(0, 10)
        r.set('vencimento', dt + ' 00:00:00.000Z')
        r.set('status', st === 'entregue' ? 'recebido' : 'previsto')
        if (st === 'entregue') {
          r.set('data_recebimento', dt + ' 00:00:00.000Z')
          r.set('valor_recebido', o.getFloat('total') || 0)
        }
        r.set('origem', 'pedido')
        $app.save(r)
        existentes[o.id] = r
        criados++
      } catch (err) {
        out.erros.push(
          'recebivel pedido ' + o.getString('numero_tiny') + ': ' + String(err).slice(0, 80),
        )
      }
    }
    out.recebiveis = { criados: criados, ja_existiam: jaExistiam }
  }

  // =====================================================================
  // 4) Cashback 2% (decisao do dono) — 1 credito por pedido
  // =====================================================================
  if (fazerCashback) {
    const col = $app.findCollectionByNameOrId('cashback_ledger')
    const pedidos = $app.findRecordsByFilter('orders', '', 'placed_at', 5000, 0)

    const jaTem = {}
    try {
      const recs = $app.findRecordsByFilter('cashback_ledger', '', '', 5000, 0)
      for (let i = 0; i < recs.length; i++) {
        const oid = recs[i].getString('order')
        if (oid) jaTem[oid] = true
      }
    } catch (_) {}

    // saldo atual por contato
    const saldo = {}
    const ganho = {}
    const usado = {}
    try {
      const recs = $app.findRecordsByFilter('cashback_ledger', '', '', 5000, 0)
      for (let i = 0; i < recs.length; i++) {
        const cid = recs[i].getString('contact')
        const v = recs[i].getFloat('valor') || 0
        saldo[cid] = (saldo[cid] || 0) + v
        if (v > 0) ganho[cid] = (ganho[cid] || 0) + v
        else usado[cid] = (usado[cid] || 0) + Math.abs(v)
      }
    } catch (_) {}

    let creditos = 0
    let ignorados = 0
    const expira = new Date(agora.getTime() + CASHBACK_DIAS * 86400000).toISOString()

    for (let i = 0; i < pedidos.length; i++) {
      const o = pedidos[i]
      if (o.getString('status') === 'cancelado') continue
      const cid = o.getString('contact')
      if (!cid) continue
      if (jaTem[o.id]) continue

      const valor = o.getFloat('total') || 0
      if (valor <= 0) continue

      // trava 1: teto de acumulo por cliente
      const atual = saldo[cid] || 0
      if (atual >= CASHBACK_TETO) {
        ignorados++
        continue
      }
      let credito = Math.round(valor * CASHBACK_PCT) / 100
      if (atual + credito > CASHBACK_TETO) credito = CASHBACK_TETO - atual
      if (credito <= 0) {
        ignorados++
        continue
      }

      try {
        const r = new Record(col)
        r.set('contact', cid)
        r.set('order', o.id)
        r.set('tipo', 'credito')
        r.set('valor', credito)
        r.set('saldo_apos', Math.round((atual + credito) * 100) / 100)
        r.set('motivo', 'Cashback ' + CASHBACK_PCT + '% do pedido ' + o.getString('numero_tiny'))
        r.set('expira_em', expira)
        $app.save(r)
        saldo[cid] = atual + credito
        ganho[cid] = (ganho[cid] || 0) + credito
        jaTem[o.id] = true
        creditos++
      } catch (err) {
        out.erros.push(
          'cashback pedido ' + o.getString('numero_tiny') + ': ' + String(err).slice(0, 80),
        )
      }
    }

    // grava o saldo no contato (leitura rapida; a verdade e o ledger)
    let contatosAtualizados = 0
    try {
      const contatos = $app.findRecordsByFilter('contacts', '', '', 5000, 0)
      for (let i = 0; i < contatos.length; i++) {
        const c = contatos[i]
        const s = saldo[c.id] || 0
        if (!s && !ganho[c.id]) continue
        c.set('cashback_saldo', Math.round(s * 100) / 100)
        c.set('cashback_total_ganho', Math.round((ganho[c.id] || 0) * 100) / 100)
        c.set('cashback_total_usado', Math.round((usado[c.id] || 0) * 100) / 100)
        c.set('cashback_atualizado_em', new DateTime().string())
        $app.save(c)
        contatosAtualizados++
      }
    } catch (_) {}

    let passivo = 0
    for (const cid in saldo) passivo += saldo[cid]
    out.cashback = {
      creditos_gerados: creditos,
      ignorados_teto: ignorados,
      contatos_atualizados: contatosAtualizados,
      passivo_total: Math.round(passivo * 100) / 100,
      pct: CASHBACK_PCT,
      teto: CASHBACK_TETO,
      validade_dias: CASHBACK_DIAS,
    }
  }

  try {
    $app.logger().info('crm recalcular', 'resumo', JSON.stringify(out).slice(0, 600))
  } catch (_) {}

  return e.json(200, out)
})
