// GET /backend/v1/app/expo-check — valida o EXPO_TOKEN guardado em segredo.
// Tenta varias formas de confirmar o dono do token, porque a API do Expo
// mudou: `me` e `viewer` podem voltar null mesmo com token valido.
// O valor do token NUNCA sai daqui.
routerAdd('GET', '/backend/v1/app/expo-check', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const token = $secrets.get('EXPO_TOKEN') || ''
  if (!token) {
    return e.json(200, { ok: false, motivo: 'EXPO_TOKEN nao esta salvo nos segredos.' })
  }

  const info = {
    tamanho: token.length,
    tem_espaco: /\s/.test(token),
    prefixo: token.slice(0, 4),
    sufixo: token.slice(-4),
  }

  const tentativas = []

  // 1) GraphQL: me / viewer / currentUser
  const gqls = [
    { nome: 'gql.me', q: '{"query":"query { me { id username email } }"}' },
    { nome: 'gql.viewer', q: '{"query":"query { viewer { id username email } }"}' },
    {
      nome: 'gql.actor',
      q: '{"query":"query { actor { id username email } }"}',
    },
  ]
  for (let i = 0; i < gqls.length; i++) {
    try {
      const res = $http.send({
        url: 'https://api.expo.dev/graphql',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: gqls[i].q,
        timeout: 25,
      })
      const st = res.status !== undefined ? res.status : res.statusCode
      const d = res.json
      const corpo = JSON.stringify(d || {}).slice(0, 220)
      tentativas.push({ via: gqls[i].nome, http: st, corpo: corpo })
    } catch (err) {
      tentativas.push({ via: gqls[i].nome, erro: String(err).slice(0, 120) })
    }
  }

  // 2) REST v2
  const rests = ['https://api.expo.dev/v2/me', 'https://api.expo.dev/v2/auth/user']
  for (let i = 0; i < rests.length; i++) {
    try {
      const res = $http.send({
        url: rests[i],
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 25,
      })
      const st = res.status !== undefined ? res.status : res.statusCode
      const d = res.json
      const corpo = JSON.stringify(d || {}).slice(0, 220)
      tentativas.push({ via: rests[i].replace('https://api.expo.dev', ''), http: st, corpo: corpo })
    } catch (err) {
      tentativas.push({ via: rests[i], erro: String(err).slice(0, 120) })
    }
  }

  // 3) conta/ownership: se o token for valido para o projeto, esta rota do EAS responde
  try {
    const res = $http.send({
      url: 'https://api.expo.dev/graphql',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: '{"query":"query { viewer { accounts { id name owner { username } } } }"}',
      timeout: 25,
    })
    const st = res.status !== undefined ? res.status : res.statusCode
    tentativas.push({
      via: 'gql.accounts',
      http: st,
      corpo: JSON.stringify(res.json || {}).slice(0, 250),
    })
  } catch (err) {
    tentativas.push({ via: 'gql.accounts', erro: String(err).slice(0, 120) })
  }

  // considera valido se ALGUMA tentativa trouxe dado de usuario
  let valido = false
  for (let i = 0; i < tentativas.length; i++) {
    const c = String(tentativas[i].corpo || '')
    if (c.indexOf('"username"') >= 0 || c.indexOf('"accounts"') >= 0 || c.indexOf('"name"') >= 0) {
      valido = true
    }
  }

  return e.json(200, {
    ok: valido,
    info_token: info,
    tentativas: tentativas,
  })
})
