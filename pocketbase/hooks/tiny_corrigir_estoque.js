// POST /backend/v1/tiny/corrigir-estoque — restaura o estoque REAL do Tiny.
//
// O QUE ACONTECEU (23/11/2026, erro meu):
// a rota /tiny/sync-estoque leu `it.estoque` da LISTAGEM de produtos
// (`GET /produtos?limit=100`). Descobri depois que essa listagem NÃO traz
// estoque por SKU — o campo vem zerado ou ausente. Resultado: 930 produtos que
// TINHAM estoque foram gravados como 0, e a vitrine do app passaria a dizer
// "esgotado" para peça que está na prateleira.
//
// O ESTOQUE CORRETO VEM DA FICHA (`GET /produtos/{id}`), no objeto
// `estoque.quantidade` — ou em `estoque` quando for número simples. A ficha
// também pode trazer `variacoes[]` com estoque por variação.
//
// MODOS:
//   ?modo=probe   -> mostra a estrutura crua de 1 produto (diagnóstico)
//   ?modo=app     -> corrige só os PUBLICADOS no app (175, ~6 min)
//   ?modo=zero    -> corrige todos que estão com estoque 0 (o dano)
//   ?modo=all     -> corrige o catálogo inteiro (lento, ~2h)
//
// LIMITE: 1 chamada por produto, 30/min no Tiny. Por isso o modo padrão é 'app'.
routerAdd('POST', '/backend/v1/tiny/corrigir-estoque', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const modo = String(q.modo || 'app')
  const limite = Math.min(120, Math.max(1, parseInt(q.limite, 10) || 60))
  const dryRun = String(q.dry) === '1'
  // OFFSET: sem isso, cada chamada processa os MESMOS N primeiros e o
  // "faltam" nunca chega a zero — o script ficaria girando para sempre.
  const offset = Math.max(0, parseInt(q.offset, 10) || 0)

  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  let auth = null
  try {
    auth = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    auth = null
  }
  if (!auth || !auth.getString('access_token')) {
    return e.json(200, { ok: false, motivo: 'tiny_nao_conectado' })
  }

  let access = String(auth.getString('access_token'))
  const exp = auth.getDateTime('expires_at')
  if (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 180000) {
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
          encodeURIComponent(auth.getString('refresh_token')),
        timeout: 30,
      })
      let d = r.json
      if (!d && r.body) {
        const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
        d = JSON.parse(txt)
      }
      if (d && d.access_token) {
        access = String(d.access_token)
        const exp2 = parseInt(d.expires_in, 10) || 14400
        auth.set('access_token', access.slice(0, 4000))
        if (d.refresh_token) auth.set('refresh_token', String(d.refresh_token).slice(0, 4000))
        auth.set(
          'expires_at',
          new DateTime(new Date(Date.now() + (exp2 - 180) * 1000).toISOString()).string(),
        )
        $app.save(auth)
      }
    } catch (_) {}
  }

  // ---- lê a ficha de UM produto ----
  const lerFicha = function (tinyId) {
    let r = null
    try {
      r = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + encodeURIComponent(tinyId),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + access, Accept: 'application/json' },
        timeout: 25,
      })
    } catch (err) {
      return { status: 0, erro: String(err).slice(0, 80) }
    }
    const st = r.status !== undefined && r.status !== null ? r.status : r.statusCode
    let d = r.json
    if (!d && r.body) {
      try {
        const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
        d = JSON.parse(txt)
      } catch (_) {
        d = null
      }
    }
    return { status: st, dados: d }
  }

  // extrai estoque de estruturas possíveis, sem inventar
  const extrairEstoque = function (p) {
    if (!p) return null
    // 1) objeto com quantidade
    if (p.estoque && typeof p.estoque === 'object' && p.estoque.quantidade !== undefined) {
      return Number(p.estoque.quantidade) || 0
    }
    // 2) número direto
    if (typeof p.estoque === 'number') return p.estoque
    // 3) campo quantidade no topo
    if (typeof p.quantidade === 'number') return p.quantidade
    // 4) soma das variações, quando for produto pai
    if (Array.isArray(p.variacoes) && p.variacoes.length) {
      let soma = 0
      let achou = false
      for (let i = 0; i < p.variacoes.length; i++) {
        const v = p.variacoes[i]
        if (v && v.estoque && typeof v.estoque === 'object' && v.estoque.quantidade !== undefined) {
          soma += Number(v.estoque.quantidade) || 0
          achou = true
        } else if (v && typeof v.estoque === 'number') {
          soma += v.estoque
          achou = true
        }
      }
      if (achou) return soma
    }
    return null
  }

  // ---------------- MODO PROBE ----------------
  if (modo === 'probe') {
    const tinyId = String(q.id || '')
    if (!tinyId) {
      return e.json(200, { ok: false, motivo: 'informe ?id=<tiny_id>' })
    }
    const f = lerFicha(tinyId)
    const p = f.dados ? f.dados.produto || f.dados : null
    return e.json(200, {
      ok: true,
      modo: 'probe',
      status: f.status,
      estoque_extraido: extrairEstoque(p),
      campo_estoque_bruto: p ? p.estoque : null,
      tem_variacoes: p && Array.isArray(p.variacoes) ? p.variacoes.length : 0,
      campos: p ? Object.keys(p) : [],
      exemplo_variacao:
        p && Array.isArray(p.variacoes) && p.variacoes.length ? p.variacoes[0] : null,
    })
  }

  // ---------------- QUAIS CORRIGIR ----------------
  let alvo = []
  try {
    const todos = $app.findRecordsByFilter('products', '', '', 5000, 0)
    for (let i = 0; i < todos.length; i++) {
      const p = todos[i]
      if (!String(p.getString('tiny_id') || '')) continue
      if (modo === 'app') {
        if (p.getBool('no_app')) alvo.push(p)
      } else if (modo === 'zero') {
        if ((p.getFloat('stock') || 0) <= 0) alvo.push(p)
      } else {
        alvo.push(p)
      }
    }
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 150) })
  }

  const totalAlvo = alvo.length
  const lote = alvo.slice(offset, offset + limite)

  let corrigidos = 0
  let semDado = 0
  let iguais = 0
  const erros = []
  const amostra = []

  for (let i = 0; i < lote.length; i++) {
    const rec = lote[i]
    const tinyId = rec.getString('tiny_id')

    const f = lerFicha(tinyId)
    if (f.status === 429) {
      erros.push('limite de 30 req/min — continue depois')
      break
    }
    if (f.status === 401) {
      erros.push('token recusado (401)')
      break
    }
    if (f.status !== 200 || !f.dados) {
      if (erros.length < 6) erros.push(rec.getString('sku') + ': HTTP ' + f.status)
      continue
    }

    const p = f.dados.produto || f.dados
    const qtd = extrairEstoque(p)
    if (qtd === null) {
      semDado++
      continue
    }

    const atual = rec.getFloat('stock') || 0
    if (Math.abs(atual - qtd) < 0.001) {
      iguais++
      continue
    }

    if (amostra.length < 8) {
      amostra.push({
        sku: rec.getString('sku'),
        de: atual,
        para: qtd,
      })
    }

    if (!dryRun) {
      try {
        rec.set('stock', qtd)
        $app.save(rec)
        corrigidos++
      } catch (err) {
        if (erros.length < 6) erros.push('save: ' + String(err).slice(0, 70))
      }
    } else {
      corrigidos++
    }
  }

  return e.json(200, {
    ok: true,
    modo: modo,
    dry_run: dryRun,
    total_alvo: totalAlvo,
    offset: offset,
    processados: lote.length,
    corrigidos: corrigidos,
    ja_estavam_certos: iguais,
    sem_dado_de_estoque: semDado,
    faltam: Math.max(0, totalAlvo - (offset + lote.length)),
    proximo_offset: offset + lote.length,
    erros: erros.slice(0, 6),
    amostra: amostra,
    observacao:
      'Estoque lido da FICHA do produto (/produtos/{id}), não da listagem. ' +
      'Se `sem_dado_de_estoque` vier alto, a estrutura da ficha mudou e eu preciso ver o probe.',
  })
})
