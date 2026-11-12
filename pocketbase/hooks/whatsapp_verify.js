// GET /backend/v1/whatsapp/verify — verificação do webhook exigida pela Meta.
// A Meta chama uma vez, ao salvar a URL no painel: devolve o hub.challenge
// só se o hub.verify_token bater com o segredo WHATSAPP_VERIFY_TOKEN.
routerAdd('GET', '/backend/v1/whatsapp/verify', (e) => {
  const q = e.requestInfo().query || {}
  const mode = q['hub.mode'] || ''
  const token = q['hub.verify_token'] || ''
  const challenge = q['hub.challenge'] || ''

  const expected = $secrets.get('WHATSAPP_VERIFY_TOKEN') || ''
  if (!expected) {
    return e.json(503, {
      error:
        'WHATSAPP_VERIFY_TOKEN não configurado. Salve o segredo no backend antes de validar o webhook.',
    })
  }
  if (mode === 'subscribe' && token === expected) {
    return e.string(200, String(challenge))
  }
  return e.string(403, 'verify_token inválido')
})
