// POST /backend/v1/tiny/imagens-cron?t=<TINY_SYNC_SECRET> — mesma busca de fotos
// da rota autenticada, porém disparável sem sessão (para rodar em lotes pelo console).
routerAdd('POST', '/backend/v1/tiny/imagens-cron', (e) => {
  const expected = $secrets.get('TINY_SYNC_SECRET') || ''
  const given = String((e.requestInfo().query || {}).t || '')
  if (!expected || given !== expected) throw new ForbiddenError('Acesso negado.')

  let limit = parseInt((e.requestInfo().query || {}).limit, 10) || 10
  if (limit < 1) limit = 10
  if (limit > 25) limit = 25

  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''
  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    throw new BadRequestError('Tiny não conectado.')
  }
  let accessToken = authRec.getString('access_token')
  const exp = authRec.getDateTime('expires_at')
  if (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 300000) {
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
      accessToken = String(rd.access_token)
      const exp2 = parseInt(rd.expires_in, 10) || 14400
      authRec.set('access_token', accessToken.slice(0, 4000))
      if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
      authRec.set(
        'expires_at',
        new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
      )
      $app.save(authRec)
    } else {
      throw new BadRequestError('Conexão com o Tiny expirou. Reconecte em Integrações.')
    }
  }

  // maior estoque primeiro: são os produtos que o app realmente vende
  const pending = $app.findRecordsByFilter(
    'products',
    'tiny_id != "" && image_url = ""',
    '-stock',
    0,
    0,
  )
  const before = pending.length
  const batch = pending.slice(0, limit)
  let updated = 0
  let semImagem = 0
  const errors = []

  for (let i = 0; i < batch.length; i++) {
    const p = batch[i]
    const tinyId = p.getString('tiny_id')
    try {
      const res = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + tinyId + '/anexos',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 30,
      })
      if (res.statusCode === 429) {
        errors.push('limite de requisições do Tiny')
        break
      }
      if (res.statusCode !== 200) {
        errors.push('produto ' + tinyId + ': HTTP ' + res.statusCode)
        continue
      }
      let list = res.json
      if (!list) {
        try {
          list = JSON.parse(new TextDecoder('utf-8').decode(res.body))
        } catch (_) {
          list = null
        }
      }
      if (!Array.isArray(list) || list.length === 0) {
        semImagem++
        continue
      }
      let chosen = ''
      for (let k = 0; k < list.length; k++) {
        const url = String((list[k] && list[k].url) || '')
        if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(url)) {
          chosen = url
          break
        }
      }
      if (!chosen) chosen = String((list[0] && list[0].url) || '')
      if (!chosen) {
        semImagem++
        continue
      }
      p.set('image_url', chosen.slice(0, 500))
      $app.save(p)
      updated++
    } catch (err) {
      errors.push('produto ' + tinyId + ': ' + String(err && err.message ? err.message : err))
    }
  }

  return e.json(200, {
    ok: true,
    checked: batch.length,
    updated: updated,
    sem_imagem: semImagem,
    pending_before: before,
    pending_after: before - updated - semImagem,
    errors: errors.slice(0, 6),
  })
})
