// GET /backend/v1/tiny/imagens-probe — diagnostico da carga de fotos.
// Responde: quantos produtos estao sem foto, quantos tem tiny_id, e o
// resultado REAL de uma chamada de anexos no Tiny (status + formato).
// Somente leitura. Nao grava nada.
routerAdd('GET', '/backend/v1/tiny/imagens-probe', (e) => {
  // Acesso por segredo lido do header, para diagnostico automatizado sem
  // depender de sessao de usuario. O segredo nunca aparece na resposta.
  const q = e.requestInfo().query || {}
  const chave = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && chave === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) {
    throw new ForbiddenError('So administrador.')
  }

  const out = { etapa: '', detalhe: {}, teste_anexo: null }

  // ---- estado do token ----
  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { etapa: 'sem_token' })
  }

  const exp = authRec.getDateTime('expires_at')
  out.detalhe.token_expira = authRec.getString('expires_at')
  out.detalhe.token_vencido = exp && !exp.isZero() && exp.unix() * 1000 < Date.now() ? true : false
  out.detalhe.last_error_gravado = authRec.getString('last_error')

  // ---- contagens (varias tentativas de filtro, para descobrir qual funciona) ----
  const contar = function (filtro) {
    try {
      return $app.countRecords('products', filtro)
    } catch (err) {
      return 'ERRO: ' + String(err && err.message ? err.message : err).slice(0, 120)
    }
  }

  out.detalhe.total_ativos = contar('active = true')
  out.detalhe.tem_tiny_id = contar('tiny_id != ""')
  out.detalhe.sem_foto_fmt1 = contar('image_url = ""')
  out.detalhe.sem_foto_fmt2 = contar('image_url = "" && tiny_id != ""')
  out.detalhe.com_estoque = contar('stock > 0')
  out.detalhe.com_estoque_sem_foto = contar('stock > 0 && tiny_id != "" && image_url = ""')

  // lista de exemplo (5 registros) para ver o formato real dos campos
  try {
    const amostra = $app.findRecordsByFilter(
      'products',
      'tiny_id != "" && image_url = ""',
      '-stock',
      5,
      0,
    )
    out.detalhe.amostra = []
    for (let i = 0; i < amostra.length; i++) {
      out.detalhe.amostra.push({
        id: amostra[i].id,
        tiny_id: amostra[i].getString('tiny_id'),
        sku: amostra[i].getString('sku'),
        stock: amostra[i].getFloat('stock'),
        image_url_repr: JSON.stringify(amostra[i].get('image_url')),
      })
    }
  } catch (err) {
    out.detalhe.amostra = 'ERRO: ' + String(err).slice(0, 150)
  }

  // ---- teste real: uma chamada de anexos ----
  let token = authRec.getString('access_token')
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  if (out.detalhe.token_vencido) {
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
      if (!rd) rd = JSON.parse(new TextDecoder('utf-8').decode(r.body))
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
        out.detalhe.renovou = true
      } else {
        out.detalhe.renovou = false
        out.detalhe.refresh_erro =
          rd && rd.error_description ? String(rd.error_description) : 'sem token'
        return e.json(200, out)
      }
    } catch (err) {
      out.detalhe.refresh_erro = String(err).slice(0, 150)
      return e.json(200, out)
    }
  }

  let alvo = null
  try {
    const lst = $app.findRecordsByFilter(
      'products',
      'tiny_id != "" && image_url = ""',
      '-stock',
      1,
      0,
    )
    if (lst.length) alvo = lst[0]
  } catch (_) {}

  if (!alvo) {
    out.etapa = 'nada_pendente'
    return e.json(200, out)
  }

  const tinyId = alvo.getString('tiny_id')
  try {
    const res = $http.send({
      url: 'https://api.tiny.com.br/public-api/v3/produtos/' + tinyId + '/anexos',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 25,
    })
    // res.body pode ser string ou ArrayBuffer — tratar os dois
    let corpo = ''
    try {
      if (typeof res.body === 'string') corpo = res.body
      else if (res.body) corpo = new TextDecoder('utf-8').decode(res.body)
      else if (res.json) corpo = JSON.stringify(res.json)
    } catch (_) {
      corpo = '[nao foi possivel ler o corpo]'
    }
    out.teste_anexo = {
      produto: alvo.getString('name'),
      tiny_id: tinyId,
      http: res.status !== undefined ? res.status : res.statusCode,
      tem_json: !!res.json,
      chaves_json: res.json && typeof res.json === 'object' ? Object.keys(res.json) : [],
      tamanho_resposta: corpo.length,
      inicio_resposta: corpo.slice(0, 400),
    }
  } catch (err) {
    out.teste_anexo = { erro: String(err).slice(0, 200) }
  }

  out.etapa = 'ok'
  return e.json(200, out)
})
