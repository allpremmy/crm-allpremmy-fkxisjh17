// POST /backend/v1/tiny/tabela-medidas — extrai a TABELA DE MEDIDAS que já está
// escrita na descrição de cada produto no Tiny.
//
// Descoberto em 15/11/2026 (o dono avisou: "as medidas estão todas no Tiny"):
// as fichas trazem a tabela real por tamanho, no formato
//
//   Medidas:
//   Torax (Cintura) / Manga / Comprimento
//    P: 47cm / 20cm / 68cm
//    M: 49cm / 21cm / 70cm
//    G: 50cm / 21cm / 73cm
//   GG: 52cm / 22cm / 75cm
//   Margem de erro 1/2cm
//
// Isso é MUITO melhor que a tabela de modelagem padrão que eu tinha semeado:
// é a medida da peça da AllPremmy, medida por vocês. A diferença importa — a
// padrão de mercado erra o caimento de uma modelagem slim.
//
// O que faz: lê a descrição (GET /produtos/{id}), acha o bloco de medidas,
// interpreta o CABEÇALHO para saber a ordem das colunas (varia: às vezes é
// "Tórax / Manga / Comprimento", às vezes "Tórax / Comprimento / Manga") e
// grava em `size_guides` como categoria `modelo:<sku-base>`.
//
// Por que uma categoria por MODELO e não por categoria de produto: a Gola Polo
// Aruba Slim não veste igual à Camiseta Core. Cada modelagem tem sua tabela, e
// o cliente precisa ver a da peça que está olhando.
//
// Limite Tiny: 30 req/min. Teto de 20 por execução, feito para rodar em lote.
routerAdd('POST', '/backend/v1/tiny/tabela-medidas', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porCron = String(q.t || '') === ($secrets.get('TINY_SYNC_SECRET') || '-')
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porCron && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const teto = Math.min(Math.max(parseInt(body.teto, 10) || 20, 1), 26)
  const forcar = !!body.forcar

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
          encodeURIComponent(authRec.getString('refresh_token')),
        timeout: 30,
      })
      let rd = r.json
      if (!rd && r.body) rd = JSON.parse(new TextDecoder('utf-8').decode(r.body))
      if (rd && rd.access_token) {
        token = String(rd.access_token)
        authRec.set('access_token', token.slice(0, 4000))
        if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
        const exp2 = parseInt(rd.expires_in, 10) || 14400
        authRec.set(
          'expires_at',
          new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
        )
        $app.save(authRec)
      }
    } catch (_) {}
  }

  // ---- alvos: roupas publicadas no app (são as que o cliente olha) ----
  let todos = []
  try {
    todos = $app.findRecordsByFilter('products', '', '-stock', 4000, 0)
  } catch (_) {
    return e.json(200, { ok: false, motivo: 'Falha ao ler o catalogo.' })
  }

  const ROUPA = { camiseta: 1, camisa: 1, calca: 1, bermuda: 1 }
  const comTabela = {}
  // quais modelos já têm tabela gravada
  try {
    const existentes = $app.findRecordsByFilter('size_guides', '', 'categoria', 3000, 0)
    for (let i = 0; i < existentes.length; i++) {
      const c = existentes[i].getString('categoria')
      if (c.indexOf('modelo:') === 0) comTabela[c] = true
    }
  } catch (_) {}

  const skuBase = function (sku) {
    const s = String(sku || '').trim()
    if (!s) return ''
    const m = /^(.*?)-\d{1,3}$/.exec(s)
    return m ? m[1] : s
  }

  const pendentes = []
  const vistos = {}
  for (let i = 0; i < todos.length; i++) {
    const r = todos[i]
    if (!r.getBool('no_app') || !r.getBool('active')) continue
    if (!ROUPA[r.getString('category')]) continue
    const base = skuBase(r.getString('sku'))
    if (!base) continue
    if (comTabela['modelo:' + base] && !forcar) continue
    if (vistos[base]) continue // um SKU por modelo basta: a tabela é do modelo
    vistos[base] = true
    pendentes.push({ rec: r, base: base })
  }

  if (!pendentes.length) {
    return e.json(200, { ok: true, processados: 0, motivo: 'Todos os modelos ja tem tabela.' })
  }

  // ---- lê a descrição e interpreta ----
  const arred = function (v) {
    return Math.round(Number(v) * 10) / 10
  }

  let processados = 0
  let comTabelaAchada = 0
  let semTabela = 0
  let parouPor429 = false
  const modelos = []
  const erros = []

  for (let i = 0; i < pendentes.length && processados < teto; i++) {
    const alvo = pendentes[i]
    const tinyId = alvo.rec.getString('tiny_id')
    if (!tinyId) continue
    try {
      const res = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + encodeURIComponent(tinyId),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 30,
      })
      const st = res.status !== undefined ? res.status : res.statusCode
      if (st === 429) {
        parouPor429 = true
        break
      }
      if (st !== 200) {
        processados++
        semTabela++
        continue
      }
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
      if (!d) {
        processados++
        semTabela++
        continue
      }

      // o Tiny devolve HTML: converte para texto preservando as quebras de
      // linha, que é o que separa cabeçalho de linhas de medida
      const limpar = function (s) {
        let t = String(s || '')
        t = t.replace(/<br\s*\/?>/gi, '\n')
        t = t.replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
        t = t.replace(/<[^>]+>/g, ' ')
        t = t.replace(/&nbsp;/g, ' ')
        t = t.replace(/&amp;/g, '&')
        t = t.replace(/&aacute;/g, 'a').replace(/&eacute;/g, 'e')
        t = t.replace(/&iacute;/g, 'i').replace(/&oacute;/g, 'o')
        t = t.replace(/&uacute;/g, 'u').replace(/&atilde;/g, 'a')
        t = t.replace(/&otilde;/g, 'o').replace(/&ccedil;/g, 'c')
        t = t.replace(/\u00a0/g, ' ')
        t = t.replace(/[ \t]+/g, ' ')
        return t
      }
      const texto = limpar(d.descricaoComplementar || '') + '\n' + limpar(d.observacoes || '')

      // ---- acha o bloco de medidas ----
      const linhas = texto.split('\n')
      let inicio = -1
      for (let L = 0; L < linhas.length; L++) {
        if (/medidas?\s*:/i.test(linhas[L])) {
          inicio = L
          break
        }
      }
      if (inicio < 0) {
        processados++
        semTabela++
        continue
      }

      // ---- cabeçalho: define a ORDEM das colunas ----
      // varia entre "Torax / Manga / Comprimento" e "Torax / Comprimento / Manga"
      let colunas = []
      for (let L = inicio + 1; L < Math.min(inicio + 4, linhas.length); L++) {
        const l = String(linhas[L] || '')
        if (l.indexOf('/') > 0 && !/\d+\s*cm/i.test(l)) {
          colunas = l
            .split('/')
            .map(function (x) {
              return x.trim().toLowerCase()
            })
            .filter(function (x) {
              return x
            })
          break
        }
      }
      if (!colunas.length) colunas = ['torax', 'manga', 'comprimento']

      const idxTorax = colunas.indexOf('torax') >= 0 ? colunas.indexOf('torax') : 0
      let idxComp = -1
      let idxManga = -1
      for (let c = 0; c < colunas.length; c++) {
        if (colunas[c].indexOf('comprimento') >= 0 && idxComp < 0) idxComp = c
        if (colunas[c].indexOf('manga') >= 0 && idxManga < 0) idxManga = c
      }
      if (idxComp < 0) idxComp = colunas.length - 1
      if (idxManga < 0) idxManga = -1

      // ---- linhas: "P: 47cm / 20cm / 68cm" ----
      const achadas = []
      const reLinha =
        /^\s*([A-Z]{1,3}|\d{2})\s*[:.]\s*([\d,.]+)\s*cm?\s*\/\s*([\d,.]+)\s*cm?\s*(?:\/\s*([\d,.]+)\s*cm?)?/i
      for (let L = inicio + 1; L < Math.min(inicio + 20, linhas.length); L++) {
        const m = reLinha.exec(String(linhas[L] || ''))
        if (!m) continue
        const tam = String(m[1]).toUpperCase()
        const vals = [m[2], m[3], m[4]]
          .filter(function (v) {
            return v
          })
          .map(function (v) {
            return parseFloat(String(v).replace(',', '.'))
          })
          .filter(function (v) {
            return v > 0
          })
        if (!vals.length) continue
        achadas.push({
          tamanho: tam,
          torax: vals[idxTorax] || 0,
          comprimento: idxComp >= 0 && vals[idxComp] ? vals[idxComp] : 0,
          manga: idxManga >= 0 && vals[idxManga] ? vals[idxManga] : 0,
        })
      }

      if (!achadas.length) {
        processados++
        semTabela++
        continue
      }

      // ---- grava: apaga a tabela antiga desse MODELO e escreve a nova ----
      const categoria = 'modelo:' + alvo.base
      try {
        const antigos = $app.findRecordsByFilter('size_guides', 'categoria = {:c}', '', 100, 0, {
          c: categoria,
        })
        for (let a = 0; a < antigos.length; a++) $app.delete(antigos[a])
      } catch (_) {}

      const col = $app.findCollectionByNameOrId('size_guides')
      for (let n = 0; n < achadas.length; n++) {
        const a = achadas[n]
        const r = new Record(col)
        r.set('categoria', categoria)
        r.set('tamanho', String(a.tamanho).slice(0, 10))
        r.set('torax_cm', arred(a.torax))
        r.set('comprimento_cm', arred(a.comprimento))
        r.set('manga_cm', arred(a.manga))
        r.set('ordem', n + 1)
        r.set(
          'observacao',
          'Medida oficial do modelo ' + alvo.base + ' (cadastro Tiny). Margem de erro 1/2cm.',
        )
        $app.save(r)
      }

      comTabelaAchada++
      processados++
      if (modelos.length < 10) {
        modelos.push({
          modelo: alvo.base,
          categoria_produto: alvo.rec.getString('category'),
          nome: alvo.rec.getString('name').slice(0, 40),
          colunas: colunas,
          linhas: achadas.length,
          amostra: achadas.slice(0, 2),
        })
      }
    } catch (err) {
      processados++
      semTabela++
      if (erros.length < 8) {
        erros.push(alvo.base + ': ' + String(err && err.message ? err.message : err).slice(0, 70))
      }
    }
  }

  return e.json(200, {
    ok: true,
    processados: processados,
    com_tabela: comTabelaAchada,
    sem_tabela: semTabela,
    faltam_modelos: Math.max(0, pendentes.length - processados),
    parou_por_limite: parouPor429,
    modelos: modelos,
    erros: erros,
  })
})
