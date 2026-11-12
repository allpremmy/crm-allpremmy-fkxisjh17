// GET /backend/v1/tiny/connect-url — devolve a URL de autorização do Tiny (v3).
// O admin abre no navegador, autoriza, e o Tiny volta em /backend/v1/tiny/callback.
routerAdd(
  'GET',
  '/backend/v1/tiny/connect-url',
  (e) => {
    if (e.auth && e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('Apenas administradores conectam o Tiny.')
    }
    const clientId = $secrets.get('TINY_CLIENT_ID') || ''
    if (!clientId) {
      return e.json(400, {
        error:
          'Falta TINY_CLIENT_ID. Crie o aplicativo em Tiny → Aplicativos (API v3) e salve o Client ID.',
      })
    }
    const host = e.request.host || ''
    const redirectTo = 'https://' + host + '/backend/v1/tiny/callback'

    const stateSecret = $secrets.get('TINY_STATE_SECRET') || ''
    const state = stateSecret
      ? $security.createJWT({ p: 'tiny-connect', t: Date.now() }, stateSecret, 900)
      : ''

    let url =
      'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/auth' +
      '?response_type=code' +
      '&client_id=' +
      encodeURIComponent(clientId) +
      '&redirect_uri=' +
      encodeURIComponent(redirectTo) +
      '&scope=openid'
    if (state) url += '&state=' + encodeURIComponent(state)

    return e.json(200, { url: url, redirectUri: redirectTo })
  },
  $apis.requireAuth(),
)
