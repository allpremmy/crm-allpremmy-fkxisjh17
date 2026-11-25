// POST /backend/v1/app/limpar-vitrine — tira do app o que não pode ser vendido.
//
// CONTEXTO (25/11/2026): o dono quer publicar o app na Play Store e App Store.
// Medi a vitrine do app: 175 produtos, TODOS com foto (bom), mas **52 estão
// sem estoque**. Loja de app com metade do catálogo esgotado é o que faz o
// cliente instalar, ver "esgotado" e desinstalar — e desinstalação derruba o
// ranking na loja.
//
// REGRA: produto publicado no app PRECISA de foto + preço + estoque. Se faltar
// estoque, sai da vitrine (no_app = false) mas NÃO é apagado — volta sozinho
// quando o estoque voltar.
routerAdd('POST', '/backend/v1/app/limpar-vitrine', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const dryRun = String(q.dry) === '1'
  const acao = String(q.acao || 'despublicar_sem_estoque')

  const prods = []
  try {
    const lista = $app.findRecordsByFilter('products', '', '', 6000, 0)
    for (let i = 0; i < lista.length; i++) prods.push(lista[i])
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 140) })
  }

  const resumo = {
    ok: true,
    acao: acao,
    dry_run: dryRun,
    total: prods.length,
    publicados_antes: 0,
    publicados_depois: 0,
    despublicados: 0,
    republicados: 0,
    motivos: { sem_foto: 0, sem_preco: 0, sem_estoque: 0 },
    lista: [],
    erros: [],
  }

  for (let i = 0; i < prods.length; i++) {
    const p = prods[i]
    const noApp = p.getBool('no_app')
    if (noApp) resumo.publicados_antes++

    const temFoto =
      !!String(p.getString('image_url') || '').trim() ||
      (Array.isArray(p.get('galeria')) && p.get('galeria').length > 0)
    const temPreco = (p.getFloat('price') || 0) > 0
    const temEstoque = (p.getFloat('stock') || 0) > 0

    if (acao === 'republicar') {
      // volta para o app quem tem os três requisitos e está fora
      if (!noApp && temFoto && temPreco && temEstoque) {
        if (!dryRun) {
          try {
            p.set('no_app', true)
            const agora = new DateTime()
            p.set('publicado_em', agora.string())
            p.set('publicado_por', 'jarvis-limpar-vitrine')
            $app.save(p)
          } catch (err) {
            if (resumo.erros.length < 5) resumo.erros.push(String(err).slice(0, 70))
            continue
          }
        }
        resumo.republicados++
      }
      continue
    }

    if (!noApp) continue

    // está publicado: confere se pode
    let motivo = ''
    if (!temFoto) motivo = 'sem_foto'
    else if (!temPreco) motivo = 'sem_preco'
    else if (!temEstoque) motivo = 'sem_estoque'

    if (!motivo) continue

    resumo.motivos[motivo]++
    if (resumo.lista.length < 30) {
      resumo.lista.push({
        sku: String(p.getString('sku') || ''),
        nome: String(p.getString('name') || '').slice(0, 38),
        motivo: motivo,
      })
    }

    if (dryRun) {
      resumo.despublicados++
      continue
    }

    try {
      p.set('no_app', false)
      $app.save(p)
      resumo.despublicados++
    } catch (err) {
      if (resumo.erros.length < 5) resumo.erros.push(String(err).slice(0, 70))
    }
  }

  resumo.publicados_depois = dryRun
    ? resumo.publicados_antes - resumo.despublicados + resumo.republicados
    : resumo.publicados_antes - resumo.despublicados + resumo.republicados

  resumo.mensagem =
    acao === 'republicar'
      ? 'Republicados ' + resumo.republicados + ' produto(s) que agora tem foto, preco e estoque.'
      : 'Saíram da vitrine ' +
        resumo.despublicados +
        ' produto(s): ' +
        resumo.motivos.sem_estoque +
        ' por falta de estoque, ' +
        resumo.motivos.sem_foto +
        ' sem foto, ' +
        resumo.motivos.sem_preco +
        ' sem preco. Nada foi apagado — voltam com ?acao=republicar quando o estoque retornar.'

  return e.json(200, resumo)
})
