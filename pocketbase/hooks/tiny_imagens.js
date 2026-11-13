// POST /backend/v1/tiny/imagens — busca no Tiny a foto dos produtos que ainda
// não têm image_url. A API v3 só devolve anexos por produto
// (GET /produtos/{id}/anexos), então cada produto custa 1 requisição: o limite
// do Tiny é 30 req/min nos planos de entrada e 60 nos maiores. Por isso a rota
// processa um lote pequeno por chamada (padrão 20, máximo 30) e o cliente
// chama de novo até o retorno vir com pending_after = 0.
routerAdd(
  'POST',
  '/backend/v1/tiny/imagens',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faça login.')
    if (e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('Apenas administradores atualizam imagens.')
    }

    const q = e.requestInfo().query || {}
    let limit = parseInt(q.limit, 10) || 20
    if (limit < 1) limit = 20
    if (limit > 30) limit = 30

    const clientId = $secrets.get('TINY_CLIENT_ID') || ''
    const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''
    if (!clientId || !clientSecret) {
      throw new BadRequestError('Tiny não configurado (faltam TINY_CLIENT_ID/SECRET).')
    }

    // ---- token: usa o salvo e renova se estiver vencido ----
    let authRec = null
    try {
      authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
    } catch (_) {
      authRec = null
    }
    if (!authRec || !authRec.getString('access_token')) {
      throw new BadRequestError('Conecte o Tiny em Integrações antes de buscar imagens.')
    }
    let accessToken = authRec.getString('access_token')
    const exp = authRec.getDateTime('expires_at')
    const expired = exp && !exp.isZero() && exp.unix() * 1000 < Date.now()
    if (expired) {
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
      if (!rd) {
        try {
          rd = JSON.parse(new TextDecoder('utf-8').decode(r.body))
        } catch (_) {
          rd = null
        }
      }
      if (!rd || !rd.access_token) {
        throw new BadRequestError('A conexão com o Tiny expirou. Reconecte em Integrações.')
      }
      accessToken = String(rd.access_token)
      const exp2 = parseInt(rd.expires_in, 10) || 14400
      authRec.set('access_token', accessToken.slice(0, 4000))
      if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
      authRec.set(
        'expires_at',
        new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
      )
      $app.save(authRec)
    }

    // ---- quais produtos faltam ----
    const pending = $app.findRecordsByFilter(
      'products',
      'tiny_id != "" && image_url = ""',
      '',
      0,
      0,
    )
    const totalPendingBefore = pending.length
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
        if (res.statusCode === 401) {
          throw new BadRequestError(
            'Token do Tiny recusado (401). Reconecte o Tiny em Integrações e tente de novo.',
          )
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
        // primeiro anexo de imagem é a foto principal no Tiny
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
        if (err && String(err.message || '').indexOf('401') >= 0) throw err
        errors.push('produto ' + tinyId + ': ' + String(err && err.message ? err.message : err))
      }
    }

    return e.json(200, {
      ok: true,
      checked: batch.length,
      updated: updated,
      sem_imagem: semImagem,
      pending_before: totalPendingBefore,
      pending_after: totalPendingBefore - updated - semImagem,
      errors: errors.slice(0, 6),
    })
  },
  $apis.requireAuth(),
)
