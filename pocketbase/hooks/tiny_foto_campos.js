// GET /backend/v1/tiny/foto-campos/{tiny_id} — onde a FOTO mora na ficha do Tiny.
//
// CONTEXTO (20/11/2026): o dono afirma que TODOS os produtos têm foto no Tiny,
// mas a rota de anexos responde [] para 90% deles. Ou ele está vendo a foto em
// outro lugar, ou existe um campo que eu não estou lendo.
//
// Esta rota testa TODOS os caminhos possíveis e devolve qual tem conteúdo:
//   1) /produtos/{id}/anexos      (o que eu já uso)
//   2) /produtos/{id}             campo `anexos`
//   3) /produtos/{id}             campo `imagens`
//   4) /produtos/{id}             campo `image` / `imagem` / `foto`
//   5) /produtos/{id}/imagens     (se existir)
//
// Devolve o mapa de campos com URL de imagem encontrada, e a explicação.
routerAdd('GET', '/backend/v1/tiny/foto-campos/{id}', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const tinyId = String(e.request.pathValue('id') || '')
  if (!tinyId) throw new BadRequestError('Informe o id.')

  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { ok: false, motivo: 'sem_token' })
  }

  let token = String(authRec.getString('access_token'))
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''
  const exp = authRec.getDateTime('expires_at')
  if (
    (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000) ||
    String(q.forcar) === '1'
  ) {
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
        $app.save(authRec)
      }
    } catch (_) {}
  }

  const buscar = function (caminho) {
    let r = null
    try {
      r = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3' + caminho,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 30,
      })
    } catch (err) {
      return { status: 0, erro: String(err).slice(0, 120), dados: null }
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

  // ---- 1) a ficha completa ----
  const ficha = buscar('/produtos/' + encodeURIComponent(tinyId))
  const p = ficha.dados ? ficha.dados.produto || ficha.dados : null

  const achados = []
  const procurarUrl = function (obj, caminho, profundidade) {
    if (profundidade > 4 || !obj) return
    if (typeof obj === 'string') {
      if (/^https?:\/\/.+\.(jpg|jpeg|png|webp|gif)/i.test(obj)) {
        achados.push({ caminho: caminho, url: obj.slice(0, 120) })
      }
      return
    }
    if (Array.isArray(obj)) {
      for (let i = 0; i < Math.min(6, obj.length); i++) {
        procurarUrl(obj[i], caminho + '[' + i + ']', profundidade + 1)
      }
      return
    }
    if (typeof obj === 'object') {
      const chaves = Object.keys(obj)
      for (let i = 0; i < chaves.length; i++) {
        procurarUrl(obj[chaves[i]], caminho + '.' + chaves[i], profundidade + 1)
      }
    }
  }
  if (p) procurarUrl(p, 'produto', 0)

  // ---- 2) a rota de anexos ----
  const anexos = buscar('/produtos/' + encodeURIComponent(tinyId) + '/anexos')
  let qtdAnexos = null
  const urlsAnexo = []
  if (Array.isArray(anexos.dados)) {
    qtdAnexos = anexos.dados.length
    for (let i = 0; i < Math.min(4, anexos.dados.length); i++) {
      urlsAnexo.push(String(anexos.dados[i].url || '').slice(0, 120))
    }
  }

  // ---- 3) outros endpoints que podem ter imagem ----
  const tentativas = {}
  const rotas = ['/imagens', '/fotos', '/midias', '/galeria']
  for (let i = 0; i < rotas.length; i++) {
    const r = buscar('/produtos/' + encodeURIComponent(tinyId) + rotas[i])
    if (r.status !== 404 && r.status !== 405) {
      tentativas[rotas[i]] = {
        status: r.status,
        tem_dados: !!r.dados,
        qtd: Array.isArray(r.dados) ? r.dados.length : null,
      }
    }
  }

  return e.json(200, {
    ok: true,
    tiny_id: tinyId,
    nome: p ? String(p.descricao || p.nome || '').slice(0, 70) : '',
    anexos_qtd: qtdAnexos,
    anexos_urls: urlsAnexo,
    urls_encontradas_na_ficha: achados,
    total_urls_na_ficha: achados.length,
    outros_endpoints: tentativas,
    campos_da_ficha: p ? Object.keys(p) : [],
    conclusao:
      qtdAnexos === 0 && achados.length === 0
        ? 'A API nao devolve nenhuma imagem deste produto em lugar nenhum.'
        : qtdAnexos && qtdAnexos > 0
          ? 'A FOTO ESTA EM /anexos — voce pode usar esta.'
          : 'A foto aparece em outro campo da ficha: ' + achados[0].caminho,
  })
})
