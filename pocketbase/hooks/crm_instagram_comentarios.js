// Instagram — comentarios e automacoes (missao 2 e 3).
//
// O QUE ESTA ROTA FAZ:
//   GET  /crm/instagram/comentarios   -> lista comentarios capturados + pendentes
//   POST /crm/instagram/comentarios   -> grava comentarios lidos pelo agente
//   GET  /crm/instagram/automacoes    -> as automacoes ligadas/desligadas
//   POST /crm/instagram/automacoes    -> liga/desliga e edita o texto
//
// POR QUE UM REGISTRO DE AUTOMACAO: o dono pediu mensagem automatica para quem
// segue a loja. Antes de ligar qualquer coisa automatica, precisa existir:
//   1) o texto aprovado (ele escreve ou aprova)
//   2) o registro de que esta ligado
//   3) a possibilidade de desligar em 1 clique
// Automacao sem botao de desligar e o que estraga a conta.
routerAdd('GET', '/backend/v1/crm/instagram/comentarios', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const coments = $app.findRecordsByFilter('instagram_comentarios', '', '-comentado_em', 300, 0)

  const pendentes = []
  const respondidos = []
  for (let i = 0; i < coments.length; i++) {
    const c = coments[i]
    const item = {
      id: c.id,
      comment_id: c.getString('comment_id'),
      media_id: c.getString('media_id'),
      autor: c.getString('autor'),
      texto: String(c.getString('texto') || '').slice(0, 300),
      comentado_em: String(c.getString('comentado_em')).slice(0, 16),
      respondido: c.getBool('respondido'),
      resposta: c.getString('resposta'),
      tem_pergunta: c.getBool('tem_pergunta'),
      tem_link_perfil: c.getBool('tem_link_perfil'),
    }
    if (item.respondido) respondidos.push(item)
    else pendentes.push(item)
  }

  return e.json(200, {
    total: coments.length,
    pendentes: pendentes.length,
    respondidos: respondidos.length,
    lista_pendentes: pendentes.slice(0, 50),
    lista_respondidos: respondidos.slice(0, 20),
    regra_meta:
      'Comentário pode ser respondido com texto livre, até 4 hashtags e 1 link. Resposta de comentário é pública.',
  })
})

routerAdd('POST', '/backend/v1/crm/instagram/comentarios', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const lista = body.comentarios || []
  const col = $app.findCollectionByNameOrId('instagram_comentarios')
  let novas = 0

  for (let i = 0; i < lista.length; i++) {
    const c = lista[i]
    const cid = String(c.comment_id || c.id || '')
    if (!cid) continue
    let existe = null
    try {
      existe = $app.findFirstRecordByFilter('instagram_comentarios', 'comment_id = {:c}', {
        c: cid,
      })
    } catch (_) {
      existe = null
    }
    if (existe) continue

    const rec = new Record(col)
    rec.set('comment_id', cid)
    if (c.media_id) rec.set('media_id', String(c.media_id))
    if (c.autor) rec.set('autor', String(c.autor))
    rec.set('texto', String(c.texto || '').slice(0, 2000))
    if (c.em) rec.set('comentado_em', String(c.em))
    rec.set('respondido', false)

    // heuristica simples: tem interrogação = pergunta
    const txt = String(c.texto || '')
    rec.set('tem_pergunta', txt.indexOf('?') >= 0)
    rec.set(
      'tem_link_perfil',
      txt.indexOf('valor') >= 0 || txt.indexOf('preço') >= 0 || txt.indexOf('preco') >= 0,
    )
    try {
      $app.save(rec)
      novas++
    } catch (_) {}
  }

  return e.json(200, { ok: true, novos: novas })
})

routerAdd('GET', '/backend/v1/crm/instagram/automacoes', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const recs = $app.findRecordsByFilter('instagram_automacoes', '', 'nome', 100, 0)
  const lista = []
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i]
    lista.push({
      id: r.id,
      chave: r.getString('chave'),
      nome: r.getString('nome'),
      descricao: r.getString('descricao'),
      ligada: r.getBool('ligada'),
      texto: r.getString('texto'),
      ultima_execucao: String(r.getString('ultima_execucao')).slice(0, 16),
      execucoes: r.getInt('execucoes') || 0,
    })
  }

  return e.json(200, { total: lista.length, automacoes: lista })
})

routerAdd('POST', '/backend/v1/crm/instagram/automacoes', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const chave = String(body.chave || '')
  if (!chave) throw new BadRequestError('Informe a automação.')

  let rec = null
  try {
    rec = $app.findFirstRecordByFilter('instagram_automacoes', 'chave = {:c}', { c: chave })
  } catch (_) {
    rec = null
  }
  if (!rec) throw new NotFoundError('Automação não encontrada.')

  if (body.ligada !== undefined) rec.set('ligada', !!body.ligada)
  if (body.texto !== undefined) rec.set('texto', String(body.texto).slice(0, 900))
  try {
    $app.save(rec)
  } catch (err) {
    throw new BadRequestError('Não foi possível salvar: ' + String(err).slice(0, 100))
  }

  return e.json(200, { ok: true, chave: chave, ligada: rec.getBool('ligada') })
})
