// POST /backend/v1/tiny/dimensoes — importa PESO E MEDIDAS do Tiny para o catálogo.
//
// Descoberto em 14/11/2026: o dono confirmou que o cadastro do Tiny está todo
// preenchido (ele vende em marketplaces, que exigem peso e medidas). Mas a
// listagem GET /produtos NÃO traz dimensões — só a ficha individual
// GET /produtos/{id}. O sync atual nunca chamou a ficha, então os 3.417
// produtos ficaram com peso_kg = 0 e toda cotação caía no pacote padrão.
//
// Formato real devolvido pelo Tiny (v3), confirmado por inspeção:
//   dimensoes: { altura: 3, largura: 16, comprimento: 25,
//                pesoLiquido: 0.2, pesoBruto: 0.25, diametro: 0,
//                quantidadeVolumes: 0, embalagem: { tipo: 2, descricao: "" } }
//   marca:     { id, nome: "ALLPREMMY" }
//   categoria: { id, nome, caminhoCompleto: "CAMISETA -> PREMIUM" }
//   seo:       { titulo, descricao, keywords: [] }
//
// Regra de peso: usa pesoBruto (é o que a transportadora cobra). Cai para
// pesoLiquido quando o bruto vier zero; se os dois forem zero, NÃO grava —
// gravar 0 apagaria um valor correto e o frete cairia errado em silêncio.
//
// ATENÇÃO — armadilha deste backend: `findRecordsByFilter`/`countRecords`
// com literal de texto no filtro falha no JSVM ("could not convert to
// dbx.Expression"). Por isso a seleção é feita em MEMÓRIA, varrendo o
// catálogo sem filtro. Já custou uma carga travada em 217 antes.
//
// Limite do Tiny: 30 requisições/minuto por conta, 1 por produto. Teto de 25
// por execução; a rota foi feita para ser chamada em lote até `pendentes: 0`.
//
// Modos:
//   { "teto": 25, "prioridade": "app" }   -> publicados no app primeiro (padrão)
//   { "teto": 25, "prioridade": "todos" } -> catálogo inteiro
//   { "ids": ["343607235"] }              -> força produtos específicos
//   { "forcar": true }                    -> reprocessa quem já tem peso
routerAdd('POST', '/backend/v1/tiny/dimensoes', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const syncSecret = $secrets.get('TINY_SYNC_SECRET') || '-'
  const porSegredo = esperado && k === esperado
  const porCron = String(q.t || '') === syncSecret
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porCron && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const idsDiretos = Array.isArray(body.ids) ? body.ids : []
  const prioridade = String(body.prioridade || 'app')
  const forcar = !!body.forcar
  const teto = Math.min(Math.max(parseInt(body.teto, 10) || 25, 1), 28)

  // ---------------- token do Tiny ----------------
  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { ok: false, motivo: 'Tiny nao autorizado. Reconecte em Integracoes.' })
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
      if (!rd && r.body) {
        const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
        rd = JSON.parse(txt)
      }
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

  // ---------------- varredura em memória ----------------
  let todos = []
  try {
    todos = $app.findRecordsByFilter('products', '', '-stock', 4000, 0)
  } catch (err) {
    return e.json(200, { ok: false, motivo: 'Falha ao ler o catálogo.' })
  }

  const precisa = function (r) {
    if (!r.getString('tiny_id')) return false
    if (forcar) return true
    return !(r.getFloat('peso_kg') > 0)
  }

  let alvos = []
  if (idsDiretos.length) {
    for (let i = 0; i < todos.length; i++) {
      if (idsDiretos.indexOf(todos[i].getString('tiny_id')) >= 0) alvos.push(todos[i])
    }
  } else {
    // ordena: publicados no app primeiro, depois maior estoque
    const peso = function (r) {
      let p = 0
      if (r.getBool('no_app')) p += 1000000
      p += (r.getFloat('stock') || 0) * 1000
      return p
    }
    const cand = []
    for (let i = 0; i < todos.length; i++) {
      if (precisa(todos[i])) cand.push(todos[i])
    }
    cand.sort(function (a, b) {
      return peso(b) - peso(a)
    })
    if (prioridade === 'todos') {
      // maior estoque, sem privilegiar quem está no app
      cand.sort(function (a, b) {
        return (b.getFloat('stock') || 0) - (a.getFloat('stock') || 0)
      })
    }
    alvos = cand.slice(0, 400)
  }

  const pendentesAntes = (function () {
    let n = 0
    for (let i = 0; i < todos.length; i++) if (precisa(todos[i])) n++
    return n
  })()

  if (!alvos.length) {
    return e.json(200, {
      ok: true,
      processados: 0,
      pendentes: 0,
      motivo: 'Nenhum produto pendente de peso e medidas.',
      teto: teto,
    })
  }

  // ---------------- lê a ficha e grava ----------------
  let processados = 0
  let comDimensoes = 0
  let semDimensoes = 0
  let comPesoReal = 0
  let pesosInconsistentes = 0
  let parouPor429 = false
  const erros = []
  const amostra = []
  const suspeitos = []

  const arred = function (v, casas) {
    const f = Math.pow(10, casas)
    return Math.round(Number(v) * f) / f
  }

  for (let i = 0; i < alvos.length && processados < teto; i++) {
    const rec = alvos[i]
    const tinyId = rec.getString('tiny_id')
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
        semDimensoes++
        if (erros.length < 8) erros.push(tinyId + ': HTTP ' + st)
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
      if (!d || typeof d !== 'object') {
        processados++
        semDimensoes++
        continue
      }

      // ---- peso: bruto manda, porque é o que a transportadora cobra ----
      const dim = d.dimensoes || {}
      const bruto = Number(dim.pesoBruto) || 0
      const liquido = Number(dim.pesoLiquido) || 0
      // O peso BRUTO é o que a transportadora cobra, então ele manda.
      // Mas o cadastro do Tiny tem casos invertidos (bruto 0,1 com líquido
      // 0,5 numa cueca — fisicamente impossível: embalagem não pesa menos que
      // o produto). Nesses casos usa o maior e conta como inconsistente, para
      // o dono corrigir no Tiny. Chutar o menor faria a loja pagar a
      // diferença do frete sem ninguém perceber.
      let peso = bruto
      let inconsistente = false
      if (bruto <= 0) peso = liquido
      else if (liquido > bruto) {
        peso = liquido
        inconsistente = true
        pesosInconsistentes++
      }
      const altura = Number(dim.altura) || 0
      const largura = Number(dim.largura) || 0
      const comprimento = Number(dim.comprimento) || 0

      let gravouAlgo = false
      if (peso > 0) {
        rec.set('peso_kg', arred(peso, 3))
        gravouAlgo = true
        comPesoReal++
      }
      if (altura > 0) {
        rec.set('altura_cm', arred(altura, 2))
        gravouAlgo = true
      }
      if (largura > 0) {
        rec.set('largura_cm', arred(largura, 2))
        gravouAlgo = true
      }
      if (comprimento > 0) {
        rec.set('comprimento_cm', arred(comprimento, 2))
        gravouAlgo = true
      }

      // ---- COR E TAMANHO a partir do nome do SKU ----
      // O Tiny não devolve cor e tamanho em campo próprio para variação de
      // roupa: eles estão no MEIO do nome, no padrão
      //   "Calça sarja com elastano - AZUL MARINHO - 46"
      //   "Gola Polo em V canelada linha Aruba Slim AllPremmy - PRETO - M"
      // E `products.sizes` está vazio em 100% do catálogo, então o filtro de
      // tamanho do app não tinha de onde ler. Aqui extrai os dois.
      try {
        const nomeProd = String(rec.getString('name') || '')
        const partes = nomeProd.split(' - ')
        if (partes.length >= 2) {
          // o ÚLTIMO segmento é o tamanho (é a convenção do cadastro)
          const ultimo = String(partes[partes.length - 1] || '')
            .trim()
            .toUpperCase()
          const TAMS = [
            'PP',
            'P',
            'M',
            'G',
            'GG',
            'XGG',
            'G1',
            'G2',
            'G3',
            '36',
            '37',
            '38',
            '39',
            '40',
            '41',
            '42',
            '43',
            '44',
            '45',
            '46',
            '47',
            '48',
            '49',
            '50',
            '51',
            '52',
            '53',
            '54',
            '55',
            '56',
            'UNICO',
            'ÚNICO',
            'U',
          ]
          if (TAMS.indexOf(ultimo) >= 0) {
            const tamNorm = ultimo === 'ÚNICO' ? 'UNICO' : ultimo === 'U' ? 'UNICO' : ultimo
            rec.set('sizes', [tamNorm])
            // o penúltimo costuma ser a COR, quando existe
            if (partes.length >= 3) {
              const cor = String(partes[partes.length - 2] || '').trim()
              const corUp = cor.toUpperCase()
              const ehCor =
                cor.length >= 3 &&
                cor.length <= 30 &&
                TAMS.indexOf(corUp) < 0 &&
                !/^\d+$/.test(cor) &&
                corUp !== 'MASCULINA' &&
                corUp !== 'FEMININA'
              if (ehCor && !String(rec.getString('colors') || '').trim()) {
                rec.set('colors', cor.slice(0, 60))
              }
            }
          }
        }
      } catch (_) {}

      // ---- marca e categoria viram tags de busca ----
      // Não sobrescreve tag que o dono já tenha posto à mão.
      try {
        const atual = String(rec.getString('tags') || '').trim()
        const novas = []
        if (d.marca && d.marca.nome) novas.push(String(d.marca.nome).toLowerCase())
        if (d.categoria && d.categoria.caminhoCompleto) {
          const partes = String(d.categoria.caminhoCompleto).split('->')
          for (let x = 0; x < partes.length; x++) {
            const t = partes[x].trim().toLowerCase()
            if (t && novas.indexOf(t) < 0) novas.push(t)
          }
        }
        if (d.seo && Array.isArray(d.seo.keywords)) {
          for (let x = 0; x < d.seo.keywords.length; x++) {
            const t = String(d.seo.keywords[x] || '')
              .trim()
              .toLowerCase()
            if (t && novas.indexOf(t) < 0) novas.push(t)
          }
        }
        const juntas = atual
          ? atual
              .split(',')
              .map(function (s) {
                return s.trim()
              })
              .filter(function (s) {
                return s
              })
          : []
        for (let x = 0; x < novas.length; x++) {
          if (juntas.indexOf(novas[x]) < 0 && juntas.length < 12) juntas.push(novas[x])
        }
        const final = juntas.join(', ').slice(0, 200)
        if (final && final !== atual) rec.set('tags', final)
      } catch (_) {}

      rec.set('tiny_synced_at', new DateTime().string())
      $app.save(rec)
      processados++
      if (gravouAlgo) comDimensoes++
      else semDimensoes++

      if (amostra.length < 8 && gravouAlgo) {
        amostra.push({
          nome: rec.getString('name').slice(0, 42),
          peso_kg: rec.getFloat('peso_kg'),
          cm:
            rec.getFloat('altura_cm') +
            'x' +
            rec.getFloat('largura_cm') +
            'x' +
            rec.getFloat('comprimento_cm'),
          bruto: bruto,
          liquido: liquido,
        })
      }
      if (inconsistente && suspeitos.length < 10) {
        suspeitos.push({
          nome: rec.getString('name').slice(0, 46),
          bruto: bruto,
          liquido: liquido,
          usou: peso,
        })
      }
    } catch (err) {
      processados++
      semDimensoes++
      if (erros.length < 8) {
        erros.push(tinyId + ': ' + String(err && err.message ? err.message : err).slice(0, 80))
      }
    }
  }

  return e.json(200, {
    ok: true,
    processados: processados,
    com_dimensoes: comDimensoes,
    sem_dimensoes: semDimensoes,
    com_peso: comPesoReal,
    pesos_inconsistentes: pesosInconsistentes,
    pendentes_antes: pendentesAntes,
    pendentes_depois: Math.max(0, pendentesAntes - comDimensoes),
    parou_por_limite: parouPor429,
    teto: teto,
    amostra: amostra,
    suspeitos: suspeitos,
    erros: erros,
  })
})
