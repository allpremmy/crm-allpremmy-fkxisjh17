// GET /backend/v1/tiny/callback — o Tiny volta aqui depois da autorização.
// Troca o "code" pelos tokens e guarda em tiny_auth (rota pública: o Tiny
// não manda credencial; a proteção é o state assinado com segredo).
routerAdd('GET', '/backend/v1/tiny/callback', (e) => {
  const q = e.requestInfo().query || {}
  const code = String(q.code || '')
  const state = String(q.state || '')
  const err = String(q.error || '')

  const page = function (title, detail, ok) {
    const color = ok ? '#059669' : '#dc2626'
    return (
      '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' +
      title +
      '</title></head>' +
      '<body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#f8fafc">' +
      '<div style="max-width:440px;padding:32px;background:#fff;border-radius:16px;box-shadow:0 1px 3px rgba(0,0,0,.08);text-align:center">' +
      '<h1 style="font-size:20px;margin:0 0 8px;color:' +
      color +
      '">' +
      title +
      '</h1>' +
      '<p style="color:#475569;font-size:14px;margin:0 0 20px">' +
      detail +
      '</p>' +
      '<a href="https://crm-allpremmy-74df0.goskip.app/integracoes" style="display:inline-block;background:#0f172a;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px">Voltar ao CRM</a>' +
      '</div></body></html>'
    )
  }

  if (err) {
    return e.html(
      400,
      page('Autorização cancelada', 'O Tiny não liberou o acesso (' + err + ').', false),
    )
  }
  if (!code) {
    return e.html(400, page('Código ausente', 'O Tiny não enviou o código de autorização.', false))
  }

  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''
  const stateSecret = $secrets.get('TINY_STATE_SECRET') || ''
  if (!clientId || !clientSecret) {
    return e.html(
      503,
      page('Falta configurar', 'Salve TINY_CLIENT_ID e TINY_CLIENT_SECRET no backend.', false),
    )
  }

  // valida o state (JWT curto) para recusar retornos forjados
  if (stateSecret) {
    try {
      $security.parseJWT(state, stateSecret)
    } catch (_) {
      return e.html(
        403,
        page('Link inválido', 'Este retorno não foi iniciado por este CRM.', false),
      )
    }
  }

  const redirectTo = 'https://' + (e.request.host || '') + '/backend/v1/tiny/callback'
  const res = $http.send({
    url: 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token',
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body:
      'grant_type=authorization_code' +
      '&client_id=' +
      encodeURIComponent(clientId) +
      '&client_secret=' +
      encodeURIComponent(clientSecret) +
      '&code=' +
      encodeURIComponent(code) +
      '&redirect_uri=' +
      encodeURIComponent(redirectTo),
    timeout: 30,
  })

  let data = res.json
  if (!data) {
    try {
      data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
    } catch (_) {
      data = null
    }
  }

  if (!data || !data.access_token) {
    const msg =
      data && data.error_description
        ? String(data.error_description)
        : 'Não foi possível trocar o código pelos tokens (HTTP ' + res.status + ').'
    // registra o erro para o painel mostrar
    try {
      const col = $app.findCollectionByNameOrId('tiny_auth')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
      } catch (_) {
        rec = null
      }
      if (!rec) rec = new Record(col)
      rec.set('mode', 'v3')
      rec.set('last_error', msg.slice(0, 500))
      $app.save(rec)
    } catch (_) {}
    return e.html(400, page('Falha ao conectar', msg, false))
  }

  const expiresIn = parseInt(data.expires_in, 10) || 14400
  const expiresAt = new DateTime(
    new Date(Date.now() + (expiresIn - 120) * 1000).toISOString(),
  ).string()

  try {
    const col = $app.findCollectionByNameOrId('tiny_auth')
    let rec = null
    try {
      rec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
    } catch (_) {
      rec = null
    }
    if (!rec) rec = new Record(col)
    rec.set('access_token', String(data.access_token).slice(0, 4000))
    if (data.refresh_token) rec.set('refresh_token', String(data.refresh_token).slice(0, 4000))
    rec.set('expires_at', expiresAt)
    rec.set('connected_at', new DateTime().string())
    rec.set('mode', 'v3')
    rec.set('last_error', '')
    $app.save(rec)
  } catch (saveErr) {
    return e.html(
      500,
      page('Erro ao salvar', String(saveErr && saveErr.message ? saveErr.message : saveErr), false),
    )
  }

  return e.html(
    200,
    page('Tiny conectado', 'Tokens salvos. Pode fechar esta aba e sincronizar o catálogo.', true),
  )
})
