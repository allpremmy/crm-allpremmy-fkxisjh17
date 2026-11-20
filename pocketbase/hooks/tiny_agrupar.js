// Importa produtos AGRUPADOS do Tiny: modelo (pai) + variacoes (filhos).
//
// POR QUE ESTA ROTA EXISTE:
// A importacao antiga trazia cada SKU como produto solto e adivinhava o tamanho
// pelo NOME. Isso erra: "CAMISETA MENINO - 2" e' IDADE 2, nao tamanho 2.
// O Tiny TEM a estrutura certa em GET /produtos/{id}: variacoes[] com
// grade[] = [{chave, valor}] e estoque por variacao.
//
// COMO RODA — em LOTES, de proposito:
//   POST /crm/tiny/agrupar?limite=20&offset=0&k=CHAVE
// O dono decidiu testar em 20 modelos antes de rodar nos 346. Cada execucao
// devolve um resumo para ele conferir antes de ir adiante.
//
// O QUE ELA FAZ, passo a passo:
//   1. Lista os produtos do CRM que tem tiny_id e NAO sao filhos de ninguem
//      ainda (parent_tiny_id vazio) — esses sao os candidatos a PAI.
//   2. Para cada um, chama GET /produtos/{id} no Tiny e le `variacoes`.
//   3. Se o produto TEM variacoes, marca ele como `is_modelo = true`,
//      `tipo_variacao = 'P'`, e vincula cada SKU filho que ja existe no CRM
//      pelo SKU (funciona em 99,1% conforme medido).
//   4. Le `grade[]` de cada variacao e grava `grade_chave`, `grade_valor`
//      e `grade_json` — CORRIGINDO o erro de idade x tamanho.
//   5. Soma o estoque dos filhos em `estoque_variacoes` do pai.
//   6. NAO APAGA NADA. Cada registro mantem seu tiny_id e seu id.
//
// SEGURANCA: exige PROBE_KEY ou admin. Nao mexe em `no_app` (publicacao).
routerAdd('POST', '/backend/v1/crm/tiny/agrupar', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const limite = Math.min(60, Math.max(1, parseInt(q.limite, 10) || 20))
  const offset = Math.max(0, parseInt(q.offset, 10) || 0)
  const dryRun = String(q.dry) === '1'
  // teste deterministico: processar SÓ estes tiny_ids (separados por virgula)
  const idsFixos = String(q.tiny_ids || '')
    .split(',')
    .map(function (x) {
      return x.trim()
    })
    .filter(function (x) {
      return x
    })

  // filtro por categoria (ex.: calca, camiseta). Pedido do dono em 20/11:
  // "vamos testar enviar todas as calcas como teste inicial"
  const categoria = String(q.categoria || '')
    .trim()
    .toLowerCase()
  // so modelos com estoque: evita agrupar peça que nao vende
  const somenteComEstoque = String(q.com_estoque) === '1'

  // ---------- 1) token do Tiny, com renovacao ----------
  // O access_token do Tiny dura 4 horas. Sem renovar aqui, a rota devolve
  // "resposta vazia" quando ele expira — foi o que aconteceu no primeiro
  // teste (20 respostas vazias seguidas).
  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, {
      ok: false,
      motivo: 'sem_token_tiny',
      mensagem: 'Nao ha token do Tiny salvo. Va em Integracoes no CRM e conecte o Tiny novamente.',
    })
  }

  let token = String(authRec.getString('access_token'))
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  const exp = authRec.getDateTime('expires_at')
  const precisaRenovar = exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000

  if ((precisaRenovar || String(q.forcar_token) === '1') && clientId && clientSecret) {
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
        authRec.set('last_refresh_at', new DateTime().string())
        $app.save(authRec)
      } else {
        const msg = rd && rd.error_description ? String(rd.error_description) : 'refresh falhou'
        return e.json(200, {
          ok: false,
          motivo: 'token_expirado',
          mensagem:
            'A conexao com o Tiny expirou (' +
            msg.slice(0, 120) +
            '). Va em Integracoes e clique em "Conectar Tiny" de novo.',
        })
      }
    } catch (err) {
      return e.json(200, {
        ok: false,
        motivo: 'refresh_erro',
        mensagem: String(err).slice(0, 200),
      })
    }
  }

  // ---------- 2) candidatos a PAI ----------
  // filtro simples e em memoria, porque filtro com string literal quebra
  // no backend deste Skip Cloud
  let todos = []
  try {
    todos = $app.findRecordsByFilter('products', '', '-updated', 5000, 0)
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 200) })
  }

  const candidatos = []
  for (let i = 0; i < todos.length; i++) {
    const p = todos[i]
    const tinyId = String(p.getString('tiny_id') || '')
    if (!tinyId) continue
    // modo deterministico: so os ids pedidos, ignorando os filtros
    if (idsFixos.length) {
      if (idsFixos.indexOf(tinyId) < 0) continue
      candidatos.push(p)
      continue
    }
    const paiDe = String(p.getString('parent_tiny_id') || '')
    if (paiDe) continue // ja e' filho: nao e' candidato
    const tipo = p.getString('tipo_variacao')
    if (tipo === 'V') continue
    if (categoria) {
      const cat = String(p.getString('category') || '').toLowerCase()
      if (cat !== categoria) continue
    }
    if (somenteComEstoque) {
      const est = p.getFloat('stock')
      if (!(est > 0)) continue
    }
    candidatos.push(p)
  }

  const lote = candidatos.slice(offset, offset + limite)

  const resumo = {
    ok: true,
    dry_run: dryRun,
    candidatos_total: candidatos.length,
    processados: lote.length,
    offset: offset,
    proximo_offset: offset + lote.length,
    com_variacoes: 0,
    sem_variacoes: 0,
    filhos_vinculados: 0,
    filhos_nao_encontrados: 0,
    grade_corrigida: 0,
    erros: [],
    amostra: [],
  }

  // ---------- 3) para cada candidato, ler o Tiny ----------
  for (let i = 0; i < lote.length; i++) {
    const pai = lote[i]
    const tinyId = String(pai.getString('tiny_id') || '')

    let dados = null
    try {
      const r = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + encodeURIComponent(tinyId),
        method: 'GET',
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/json',
        },
        timeout: 30,
      })
      dados = r.json || null
      if (!dados && r.body) {
        try {
          const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
          dados = JSON.parse(txt)
        } catch (_) {
          dados = null
        }
      }
      const stHttp = r.status !== undefined ? r.status : r.statusCode
      if (stHttp === 401) {
        resumo.erros.push({ tiny_id: tinyId, erro: 'Token do Tiny expirou (401).' })
        resumo.motivo = 'token_expirado'
        break
      }
      if (stHttp === 429) {
        resumo.erros.push({ tiny_id: tinyId, erro: 'Limite de 30 req/min do Tiny atingido.' })
        resumo.motivo = 'limite_tiny'
        break
      }
      if (stHttp !== 200) {
        const msg =
          dados && (dados.mensagem || (dados.erro && dados.erro.mensagem))
            ? String(dados.mensagem || dados.erro.mensagem)
            : 'HTTP ' + stHttp
        resumo.erros.push({ tiny_id: tinyId, erro: msg.slice(0, 150) })
        continue
      }
      resumo.ultimo_status = stHttp
    } catch (err) {
      resumo.erros.push({ tiny_id: tinyId, erro: 'excecao: ' + String(err).slice(0, 120) })
      continue
    }

    if (!dados) {
      resumo.erros.push({
        tiny_id: tinyId,
        erro: 'Resposta veio vazia (status ' + resumo.ultimo_status + ').',
      })
      continue
    }

    const produto = dados.produto || dados
    const variacoes = produto.variacoes || []
    // o Tiny devolve `tipo` na ficha e `tipoVariacao` na listagem: aceitar os dois
    const tipoDoProduto = String(produto.tipo || produto.tipoVariacao || '').toUpperCase()

    if (!variacoes.length) {
      resumo.sem_variacoes++
      if (!dryRun) {
        // marca o tipo para nao voltar aqui toda execucao
        try {
          pai.set('tipo_variacao', tipoDoProduto === 'P' ? 'P' : 'N')
          pai.set('is_modelo', false)
          $app.save(pai)
        } catch (_) {}
      }
      if (resumo.amostra.length < 5) {
        resumo.amostra.push({
          nome: pai.getString('name'),
          variacoes: 0,
          tipo: tipoDoProduto || 'N',
        })
      }
      continue
    }

    // ---------- 4) e' um modelo com filhos ----------
    resumo.com_variacoes++
    const nomePai = String(produto.descricao || produto.nome || pai.getString('name'))
    const skuPai = String(produto.sku || pai.getString('sku') || '')

    let somaEstoque = 0
    const chavesUsadas = {}
    const exemplosGrade = []

    for (let j = 0; j < variacoes.length; j++) {
      const v = variacoes[j]
      const skuFilho = String(v.sku || '')
      const grade = v.grade || []

      // monta {chave: valor} da grade desta variacao
      const mapa = {}
      for (let g = 0; g < grade.length; g++) {
        const item = grade[g]
        const chave = String(item.chave || '')
        const valor = String(item.valor || '')
        if (chave) {
          mapa[chave] = valor
          chavesUsadas[chave] = true
        }
      }

      const est = typeof v.estoque === 'object' && v.estoque ? v.estoque.quantidade : v.estoque
      const qtd = Number(est) || 0
      somaEstoque += qtd

      if (!skuFilho) {
        resumo.filhos_nao_encontrados++
        continue
      }

      // acha o registro do filho no CRM pelo SKU (funciona em 99,1%)
      let filho = null
      try {
        filho = $app.findFirstRecordByFilter('products', 'sku = {:s}', { s: skuFilho })
      } catch (_) {
        filho = null
      }

      if (!filho) {
        resumo.filhos_nao_encontrados++
        continue
      }

      if (!dryRun) {
        try {
          // vinculo e grade ESTRUTURADA (aqui esta a correcao do erro)
          filho.set('parent_tiny_id', tinyId)
          filho.set('parent_sku', skuPai)
          filho.set('tiny_variacao_id', String(v.id || ''))
          filho.set('tipo_variacao', 'V')
          filho.set('is_modelo', false)

          // grava todas as chaves e tambem a principal
          filho.set('grade_json', JSON.stringify(mapa))
          const listaChaves = Object.keys(mapa)
          if (listaChaves.length) {
            // chave principal: tamanho primeiro, idade depois, cor por ultimo
            let principal = listaChaves[0]
            if (mapa['Tamanho abc'] !== undefined) principal = 'Tamanho abc'
            else if (mapa['Tamanho 123'] !== undefined) principal = 'Tamanho 123'
            else if (mapa['Idade'] !== undefined) principal = 'Idade'
            else if (mapa['Cor'] !== undefined) principal = 'Cor'
            filho.set('grade_chave', principal)
            filho.set('grade_valor', String(mapa[principal] || ''))
          }

          // variation continua preenchido para nao quebrar o que ja le
          if (listaChaves.length) {
            filho.set('variation', String(mapa[listaChaves[0]] || ''))
          }

          $app.save(filho)
          resumo.filhos_vinculados++
          if (mapa['Idade'] !== undefined) resumo.grade_corrigida++
        } catch (err) {
          resumo.erros.push({
            sku: skuFilho,
            erro: String(err).slice(0, 120),
          })
        }
      } else {
        resumo.filhos_vinculados++
      }

      if (exemplosGrade.length < 4) {
        exemplosGrade.push({ sku: skuFilho, grade: mapa, estoque: qtd })
      }
    }

    // ---------- 5) marca o pai ----------
    if (!dryRun) {
      try {
        pai.set('is_modelo', true)
        pai.set('tipo_variacao', 'P')
        pai.set('qtd_variacoes', variacoes.length)
        pai.set('estoque_variacoes', somaEstoque)
        pai.set('parent_sku', skuPai)
        // nome limpo: o Tiny as vezes repete o nome do filho no pai
        if (nomePai && nomePai.length > 3) pai.set('name', nomePai.slice(0, 120))
        $app.save(pai)
      } catch (err) {
        resumo.erros.push({ tiny_id: tinyId, erro: 'ao salvar pai: ' + String(err).slice(0, 100) })
      }
    }

    if (resumo.amostra.length < 12) {
      resumo.amostra.push({
        nome: nomePai.slice(0, 60),
        sku: skuPai,
        variacoes: variacoes.length,
        estoque_somado: somaEstoque,
        chaves: Object.keys(chavesUsadas),
        exemplos: exemplosGrade,
      })
    }
  }

  resumo.restantes = Math.max(0, candidatos.length - resumo.proximo_offset)

  try {
    $app
      .logger()
      .info(
        'agrupar tiny',
        'lote',
        String(resumo.processados),
        'com_variacoes',
        String(resumo.com_variacoes),
        'filhos',
        String(resumo.filhos_vinculados),
      )
  } catch (_) {}

  return e.json(200, resumo)
})
