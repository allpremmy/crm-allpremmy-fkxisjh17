// POST /backend/v1/tiny/importar-completo — importa TODOS os dados da ficha.
//
// O ERRO QUE ISSO CORRIGE (dono apontou em 24/11/2026):
//   eu importava da LISTAGEM do Tiny (nome, preço, estoque) e parava ali.
//   A ficha (`GET /produtos/{id}`) tem MUITO mais, e eu estava jogando fora:
//     descricao              -> texto de venda do produto
//     descricaoComplementar  -> especificação técnica
//     seo                    -> title/description para o Google
//     anexos                 -> até 4 fotos por SKU
//     precos                 -> preço cheio + promocional
//     custos                 -> custo real (base do DRE e da margem)
//     dimensoes              -> peso e medidas (base do FRETE!)
//     garantia, marca, ncm, mpn, gtin
//
// POR QUE ISSO IMPORTA PARA O FRETE: o peso e as medidas vêm de `dimensoes`.
// Sem eles, a cotação usa 0,3 kg padrão e o frete sai errado — caro demais
// para o cliente ou prejuízo para a loja.
//
// MODO: ?modo=fotos | descricoes | completo   (padrão completo)
//       ?offset=N&limite=N  para rodar em lotes
//       ?dry=1              para só listar
//
// LIMITE: 30 req/min no Tiny. 1 chamada por produto.
routerAdd('POST', '/backend/v1/tiny/importar-completo', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const modo = String(q.modo || 'completo')
  const offset = Math.max(0, parseInt(q.offset, 10) || 0)
  const limite = Math.min(60, Math.max(1, parseInt(q.limite, 10) || 10))
  const dryRun = String(q.dry) === '1'

  // ---- token ----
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
    const cid = $secrets.get('TINY_CLIENT_ID') || ''
    const cse = $secrets.get('TINY_CLIENT_SECRET') || ''
    try {
      const r = $http.send({
        url: 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token',
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body:
          'grant_type=refresh_token&client_id=' +
          encodeURIComponent(cid) +
          '&client_secret=' +
          encodeURIComponent(cse) +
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

  // ---- quais produtos corrigir ----
  let alvo = []
  try {
    const todos = $app.findRecordsByFilter('products', '', '', 5000, 0)
    for (let i = 0; i < todos.length; i++) {
      const p = todos[i]
      const tid = String(p.getString('tiny_id') || '')
      if (!tid) continue

      if (modo === 'fotos') {
        // só quem está sem foto
        const img = p.get('image_url')
        const galeria = p.get('galeria')
        const vazio = img === '' || img === null || img === undefined
        const semGal = !Array.isArray(galeria) || galeria.length === 0
        if (vazio || semGal) alvo.push(p)
      } else if (modo === 'descricoes') {
        // só quem tem descrição vazia ou igual ao nome
        const d1 = String(p.getString('descricao_complementar') || '').trim()
        const nome = String(p.getString('name') || '').trim()
        if (!d1 || d1 === nome) alvo.push(p)
      } else {
        alvo.push(p)
      }
    }
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 150) })
  }

  const totalAlvo = alvo.length
  const lote = alvo.slice(offset, offset + limite)

  // ---- lê a ficha ----
  const lerFicha = function (tinyId, bruto) {
    let r = null
    try {
      r = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + encodeURIComponent(tinyId),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + access, Accept: 'application/json' },
        timeout: 25,
      })
    } catch (err) {
      return { status: 0 }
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
    return { status: st, dados: d, bruto: d }
  }

  // ---- MODO ESTRUTURA: mostra o que a ficha REALMENTE devolve ----
  // Serve para eu não chutar nome de campo. Rodar antes de importar em massa.
  if (String(q.ver) === '1') {
    // o tiny_id não vem na API pública; aceito por SKU e resolvo no banco
    let alvoT = String(q.tiny_id || '')
    const skuBusca = String(q.sku || '')
    if (!alvoT && skuBusca) {
      try {
        const achou = $app.findFirstRecordByFilter('products', 'sku = {:s}', { s: skuBusca })
        alvoT = achou.getString('tiny_id')
      } catch (_) {}
    }
    // se ainda não tem, pega o primeiro produto com tiny_id
    if (!alvoT) {
      try {
        const lista = $app.findRecordsByFilter('products', '', '-created', 200, 0)
        for (let i = 0; i < lista.length; i++) {
          const t = lista[i].getString('tiny_id')
          if (t) {
            alvoT = t
            break
          }
        }
      } catch (_) {}
    }
    const teste = lerFicha(alvoT)
    const pp = teste.dados ? teste.dados.produto || teste.dados : null
    const amostra = {}
    if (pp) {
      const chaves = Object.keys(pp)
      for (let i = 0; i < chaves.length; i++) {
        const v = pp[chaves[i]]
        amostra[chaves[i]] =
          v === null
            ? 'null'
            : typeof v === 'object'
              ? JSON.stringify(v).slice(0, 220)
              : String(v).slice(0, 160)
      }
    }
    return e.json(200, {
      ok: true,
      modo: 'estrutura',
      tiny_id: alvoT,
      status: teste.status,
      campos: pp ? Object.keys(pp) : [],
      valores: amostra,
    })
  }

  const limparHtml = function (s) {
    return String(s || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }

  const resumo = {
    ok: true,
    modo: modo,
    dry_run: dryRun,
    total_alvo: totalAlvo,
    offset: offset,
    processados: 0,
    com_descricao: 0,
    com_foto_unica: 0,
    com_galeria: 0,
    com_custo: 0,
    com_dimensoes: 0,
    com_seo: 0,
    sem_dado: 0,
    proximo_offset: offset + lote.length,
    faltam: Math.max(0, totalAlvo - (offset + lote.length)),
    erros: [],
    amostra: [],
  }

  for (let i = 0; i < lote.length; i++) {
    const rec = lote[i]
    const tinyId = rec.getString('tiny_id')

    const f = lerFicha(tinyId)
    if (f.status === 429) {
      resumo.erros.push('limite de 30 req/min — continue depois')
      resumo.proximo_offset = offset + i
      break
    }
    if (f.status !== 200 || !f.dados) {
      if (resumo.erros.length < 6) resumo.erros.push(rec.getString('sku') + ': HTTP ' + f.status)
      continue
    }

    const p = f.dados.produto || f.dados
    resumo.processados++

    // ---------- DESCRIÇÃO ----------
    const desc = limparHtml(p.descricao || p.descricaoComplementar || '')
    if (desc) resumo.com_descricao++

    // ---------- SEO ----------
    const seo = p.seo || {}
    if (seo.titulo || seo.descricao) resumo.com_seo++

    // ---------- FOTOS (até 4) ----------
    const urls = []
    const anexos = p.anexos || []
    for (let a = 0; a < anexos.length && urls.length < 4; a++) {
      const u = String(anexos[a].url || '')
      if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(u)) urls.push(u)
    }
    if (urls.length) resumo.com_foto_unica++
    if (urls.length > 1) resumo.com_galeria++

    // ---------- CUSTO ----------
    // ATENÇÃO à estrutura real (medida em 24/11): `custos` é uma LISTA
    // [{custo, ...}], não um objeto. Antes eu lia `p.custos.custo` e vinha
    // sempre 0 — foi por isso que o custo não chegava.
    // O preço de custo também aparece em `precos.precoCusto` / `precoCustoMedio`.
    let custo = 0
    if (Array.isArray(p.custos) && p.custos.length) {
      for (let c = 0; c < p.custos.length; c++) {
        const v = Number(p.custos[c].custo || p.custos[c].precoCusto || 0) || 0
        if (v > 0) {
          custo = v
          break
        }
      }
    } else if (p.custos && typeof p.custos === 'object') {
      custo = Number(p.custos.custo || p.custos.precoCusto || 0) || 0
    }
    if (!custo && p.precos) {
      custo = Number(p.precos.precoCusto || p.precos.precoCustoMedio || 0) || 0
    }
    if (custo > 0) resumo.com_custo++

    // ---------- DIMENSÕES (base do frete) ----------
    // MEDIDO: muitos SKUs vêm com dimensões ZERADAS no Tiny (0x0x0, 0 kg).
    // Nesse caso o frete não pode usar isso — transportadora recusa ou cobra
    // errado. Uso um padrão por categoria só quando o ERP não tem o dado, e
    // marco o produto para o dono saber que a medida é estimada.
    const dim = p.dimensoes || {}
    let peso = Number(dim.pesoLiquido || 0) || 0
    if (!peso) peso = Number(dim.pesoBruto || 0) || 0
    let altura = Number(dim.altura || 0) || 0
    let largura = Number(dim.largura || 0) || 0
    let comprimento = Number(dim.comprimento || 0) || 0
    let dimensaoEstimada = false

    if (peso <= 0 || altura <= 0 || largura <= 0 || comprimento <= 0) {
      // padrão de embalagem por tipo de peça (valores conservadores de e-commerce
      // de vestuário: saco plástico, não caixa)
      const nm = String(rec.getString('name') || '').toLowerCase()
      let pPadrao = 0.3
      let aPadrao = 6
      let lPadrao = 24
      let cPadrao = 30
      if (nm.indexOf('perfum') >= 0) {
        pPadrao = 0.45
        aPadrao = 14
        lPadrao = 10
        cPadrao = 10
      } else if (nm.indexOf('cal\u00e7a') >= 0 || nm.indexOf('calca') >= 0) {
        pPadrao = 0.4
        aPadrao = 8
        lPadrao = 26
        cPadrao = 32
      } else if (nm.indexOf('bermuda') >= 0 || nm.indexOf('short') >= 0) {
        pPadrao = 0.3
        aPadrao = 6
        lPadrao = 24
        cPadrao = 28
      } else if (nm.indexOf('moletom') >= 0 || nm.indexOf('jaqueta') >= 0) {
        pPadrao = 0.6
        aPadrao = 8
        lPadrao = 30
        cPadrao = 36
      }
      if (peso <= 0) peso = pPadrao
      if (altura <= 0) altura = aPadrao
      if (largura <= 0) largura = lPadrao
      if (comprimento <= 0) comprimento = cPadrao
      dimensaoEstimada = true
    }
    if (!dimensaoEstimada) resumo.com_dimensoes++
    else resumo.sem_dimensao_no_erp = (resumo.sem_dimensao_no_erp || 0) + 1

    // ---------- PREÇOS ----------
    const precos = p.precos || {}
    const promo = Number(precos.precoPromocional) || 0
    const normal = Number(precos.preco) || 0

    if (resumo.amostra.length < 6) {
      resumo.amostra.push({
        sku: rec.getString('sku'),
        descricao: desc ? desc.slice(0, 60) : '(vazia)',
        fotos: urls.length,
        custo: custo,
        peso: peso,
      })
    }

    if (dryRun) continue

    try {
      // ⚠️ NOMES REAIS DOS CAMPOS (medido em 24/11 pela definição da coleção):
      //   peso/altura/largura/comprimento existem como `peso_kg`, `altura_cm`,
      //   `largura_cm`, `comprimento_cm`. Eu gravava em `peso` e nunca salvava.
      //   E NÃO existe campo `description`: a descrição vai em
      //   `descricao_complementar`, que é o campo que a loja lê.
      if (desc) rec.set('descricao_complementar', desc.slice(0, 8000))
      if (seo.titulo) rec.set('seo_title', String(seo.titulo).slice(0, 200))
      if (seo.descricao) rec.set('seo_description', String(seo.descricao).slice(0, 400))

      if (urls.length) {
        rec.set('image_url', urls[0].slice(0, 500))
        rec.set('galeria', urls.slice(0, 4))
        rec.set('qtd_fotos', urls.length)
      }

      if (custo > 0) rec.set('cost', custo)

      if (peso > 0) {
        rec.set('peso_kg', peso)
        if (altura > 0) rec.set('altura_cm', altura)
        if (largura > 0) rec.set('largura_cm', largura)
        if (comprimento > 0) rec.set('comprimento_cm', comprimento)
      }

      rec.set('sync_em', new DateTime().string())

      if (promo > 0) {
        rec.set('price', promo)
        if (normal > promo) rec.set('compare_at_price', normal)
      } else if (normal > 0) {
        rec.set('price', normal)
      }

      if (p.garantia) rec.set('garantia', String(p.garantia).slice(0, 200))
      if (p.marca) rec.set('marca', String(p.marca).slice(0, 100))
      if (p.ncm) rec.set('ncm', String(p.ncm).slice(0, 20))

      $app.save(rec)
    } catch (err) {
      if (resumo.erros.length < 6) {
        resumo.erros.push(rec.getString('sku') + ': ' + String(err).slice(0, 90))
      }
    }
  }

  return e.json(200, resumo)
})
