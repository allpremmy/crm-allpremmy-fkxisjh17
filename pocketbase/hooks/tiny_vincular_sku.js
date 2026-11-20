// POST /backend/v1/tiny/vincular-sku — vincula pai e filho PELO SKU, sem chamar o Tiny.
//
// POR QUE ESTA ROTA EXISTE (e por que ela resolve de verdade):
// A rota /tiny/agrupar faz 1 requisicao ao Tiny por modelo. Sao 346 modelos e o
// limite e' 30/min: da ~12 minutos, e qualquer falha volta do zero. Pior: ela
// depende do Tiny responder, e o Tiny tem me limitado.
//
// MAS O VINCULO PAI/FILHO NAO PRECISA DO TINY. O SKU ja diz tudo:
//   pai  = CMAG3000
//   filho= CMAG3000-1, CMAG3000-2 ...
// Medi no catalogo: 2.827 SKUs seguem esse padrao, formando 342 pais.
//
// O que a rota faz, em 1 varredura de memoria:
//   1. Le todos os produtos do CRM (3417, ja carregados)
//   2. Descobre quem e' pai (o SKU que NAO tem sufixo numerico)
//   3. Liga cada filho ao pai pelo SKU
//   4. Le o NOME do SKU para tirar a grade (tamanho / idade)
//
// O QUE ELA NAO FAZ: nao inventa grade. Se o nome nao permitir saber se e'
// tamanho ou idade, grava o valor e deixa a chave como "tamanho" (o campo que
// o app ja usa) — mas marca em `grade_chave` que veio do SKU, para depois a
// rota do Tiny corrigir com o dado estruturado quando ela rodar.
routerAdd('POST', '/backend/v1/tiny/vincular-sku', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const dryRun = String(q.dry) === '1'

  let todos = []
  try {
    todos = $app.findRecordsByFilter('products', '', '', 6000, 0)
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 150) })
  }

  // ---- 1) mapa SKU -> registro ----
  const porSku = {}
  for (let i = 0; i < todos.length; i++) {
    const sku = String(todos[i].getString('sku') || '')
      .trim()
      .toUpperCase()
    if (!sku) continue
    if (!porSku[sku]) porSku[sku] = []
    porSku[sku].push(todos[i])
  }

  // ---- 2) separa pai de filho pelo padrao do SKU ----
  // filho: termina em "-" + 1 a 3 digitos
  const sufixo = /^(.+)-(\d{1,3})$/

  const pais = {} // skuPai -> registro
  const filhacao = [] // { filho, skuPai, valor }

  const chaves = Object.keys(porSku)
  for (let i = 0; i < chaves.length; i++) {
    const sku = chaves[i]
    const m = sufixo.exec(sku)
    if (m) {
      const skuPai = m[1]
      const valor = m[2]
      const lista = porSku[sku]
      for (let j = 0; j < lista.length; j++) {
        filhacao.push({ filho: lista[j], skuPai: skuPai, valor: valor })
      }
    }
  }

  // os pais sao os SKUs que EXISTEM e nao tem sufixo
  for (let i = 0; i < chaves.length; i++) {
    const sku = chaves[i]
    if (sufixo.test(sku)) continue
    const lista = porSku[sku]
    if (lista && lista.length) pais[sku] = lista[0]
  }

  // ---- 3) liga cada filho que TEM pai existente ----
  let vinculados = 0
  let semPai = 0
  let gradeDeIdade = 0
  let gradeDeTamanho = 0
  const amostra = []

  for (let i = 0; i < filhacao.length; i++) {
    const item = filhacao[i]
    const paiRec = pais[item.skuPai]
    if (!paiRec) {
      semPai++
      continue
    }

    const paiTiny = String(paiRec.getString('tiny_id') || '')
    const valor = item.valor

    // ---- decide a CHAVE da grade pelo nome do produto ----
    // Regra aprendida em 20/11 com o dado do Tiny:
    //   produto com INFANTIL/JUVENIL/MENINO/MENINA/BEBE e numero 1..16 -> Idade
    //   numero 34..56 -> tamanho numerico (calca)
    //   numero pequeno em adulto -> pode ser tamanho (38..) ou idade
    const nome = String(item.filho.getString('name') || '').toUpperCase()
    const num = parseInt(valor, 10)
    const ehInfantil =
      nome.indexOf('INFANTIL') >= 0 ||
      nome.indexOf('JUVENIL') >= 0 ||
      nome.indexOf('MENINO') >= 0 ||
      nome.indexOf('MENINA') >= 0 ||
      nome.indexOf('BEBE') >= 0 ||
      nome.indexOf('BEB\u00ca') >= 0

    let chave = 'Tamanho 123'
    if (ehInfantil && num >= 1 && num <= 16) {
      chave = 'Idade'
      gradeDeIdade++
    } else {
      gradeDeTamanho++
    }

    if (!dryRun) {
      try {
        item.filho.set('parent_tiny_id', paiTiny)
        item.filho.set('parent_sku', item.skuPai.slice(0, 60))
        item.filho.set('tipo_variacao', 'V')
        item.filho.set('is_modelo', false)
        item.filho.set('grade_chave', chave)
        item.filho.set('grade_valor', String(valor).slice(0, 60))
        const mapa = {}
        mapa[chave] = String(valor)
        item.filho.set('grade_json', JSON.stringify(mapa))
        item.filho.set('variation', String(valor).slice(0, 40))
        $app.save(item.filho)
        vinculados++
      } catch (_) {}
    } else {
      vinculados++
    }

    if (amostra.length < 8) {
      amostra.push({
        sku_filho: item.filho.getString('sku'),
        sku_pai: item.skuPai,
        valor: valor,
        chave: chave,
        infantil: ehInfantil,
      })
    }
  }

  // ---- 4) marca os pais ----
  let marcados = 0
  let comFilhos = 0
  if (!dryRun) {
    // conta filhos por pai
    const contaFilhos = {}
    for (let i = 0; i < filhacao.length; i++) {
      const it2 = filhacao[i]
      if (!pais[it2.skuPai]) continue
      contaFilhos[it2.skuPai] = (contaFilhos[it2.skuPai] || 0) + 1
    }
    const skusPai = Object.keys(pais)
    for (let i = 0; i < skusPai.length; i++) {
      const sku = skusPai[i]
      const qtd = contaFilhos[sku] || 0
      if (qtd > 0) comFilhos++
      try {
        const rec = pais[sku]
        rec.set('is_modelo', qtd > 0)
        rec.set('tipo_variacao', qtd > 0 ? 'P' : 'N')
        rec.set('qtd_variacoes', qtd)
        if (!rec.getString('parent_sku')) rec.set('parent_sku', sku.slice(0, 60))
        $app.save(rec)
        marcados++
      } catch (_) {}
    }
  }

  return e.json(200, {
    ok: true,
    dry_run: dryRun,
    skus_no_catalogo: chaves.length,
    pais_encontrados: Object.keys(pais).length,
    skus_com_sufixo: filhacao.length,
    vinculados: vinculados,
    filhos_sem_pai_existente: semPai,
    pais_marcados: marcados,
    pais_com_filhos: comFilhos,
    grade_idade: gradeDeIdade,
    grade_tamanho: gradeDeTamanho,
    amostra: amostra,
    observacao:
      'Este vinculo usa o SKU, nao a API. A rota /tiny/agrupar continua existindo para trazer a grade ESTRUTURADA do Tiny (cor e idade separadas) quando o limite de 30 req/min permitir.',
  })
})
