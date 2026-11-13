// Busca as fotos do Tiny em segundo plano, em lotes pequenos.
// O Tiny limita 30 requisições/min e cada foto custa 1 requisição, então o
// trabalho é fatiado: a cada meia hora pega mais 20 produtos sem foto.
// Prioriza quem tem estoque, que é o que o app realmente vende.
cronAdd('tiny_imagens_lote', '*/30 * * * *', () => {
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) return

  let accessToken = authRec.getString('access_token')
  const exp = authRec.getDateTime('expires_at')
  if (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 300000) {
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
      if (!rd || !rd.access_token) {
        authRec.set('last_error', 'refresh falhou ao buscar imagens')
        $app.save(authRec)
        return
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
    } catch (_) {
      return
    }
  }

  const pending = $app.findRecordsByFilter(
    'products',
    'tiny_id != "" && image_url = "" && stock > 0',
    '-stock',
    20,
    0,
  )
  if (!pending.length) return

  let updated = 0
  let semImagem = 0
  for (let i = 0; i < pending.length; i++) {
    const p = pending[i]
    const tinyId = p.getString('tiny_id')
    try {
      const res = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3/produtos/' + tinyId + '/anexos',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
        timeout: 25,
      })
      if (res.statusCode === 429) break
      if (res.statusCode !== 200) continue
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
    } catch (_) {}
  }

  if (updated || semImagem) {
    $app.logger().info('tiny imagens lote', 'updated', String(updated), 'sem', String(semImagem))
  }
})
