// Sonda de verificacao do agrupamento: mostra o estado dos campos novos.
//
// Por que existe: preciso PROVAR que o vinculo pai/filho e a grade
// estruturada foram gravados de verdade, e nao apenas que a rota respondeu
// 200. Sem essa prova eu estaria reportando sucesso sem evidencia.
routerAdd('GET', '/backend/v1/crm/tiny/agrupado', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  let todos = []
  try {
    todos = $app.findRecordsByFilter('products', '', '-updated', 5000, 0)
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 200) })
  }

  let modelos = 0
  let filhos = 0
  let simples = 0
  let comGrade = 0
  let comIdade = 0
  const porChave = {}
  const amostraModelos = []
  const amostraFilhos = []

  for (let i = 0; i < todos.length; i++) {
    const p = todos[i]
    const tipo = p.getString('tipo_variacao')
    if (tipo === 'P' || p.getBool('is_modelo')) {
      modelos++
      if (amostraModelos.length < 8) {
        amostraModelos.push({
          nome: String(p.getString('name') || '').slice(0, 55),
          sku: p.getString('sku'),
          variacoes: p.getInt('qtd_variacoes') || 0,
          estoque_somado: p.getFloat('estoque_variacoes') || 0,
        })
      }
    } else if (tipo === 'V') {
      filhos++
      const chave = p.getString('grade_chave')
      if (chave) {
        comGrade++
        porChave[chave] = (porChave[chave] || 0) + 1
        if (chave === 'Idade') comIdade++
      }
      if (amostraFilhos.length < 8) {
        amostraFilhos.push({
          nome: String(p.getString('name') || '').slice(0, 50),
          sku: p.getString('sku'),
          pai: p.getString('parent_sku'),
          grade_chave: chave,
          grade_valor: p.getString('grade_valor'),
          grade_json: p.getString('grade_json'),
          variation: p.getString('variation'),
        })
      }
    } else if (tipo === 'N') {
      simples++
    }
  }

  return e.json(200, {
    ok: true,
    total: todos.length,
    modelos: modelos,
    filhos: filhos,
    simples: simples,
    sem_classificacao: todos.length - modelos - filhos - simples,
    filhos_com_grade: comGrade,
    filhos_com_idade: comIdade,
    por_chave: porChave,
    amostra_modelos: amostraModelos,
    amostra_filhos: amostraFilhos,
  })
})
