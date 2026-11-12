// GET /backend/v1/whatsapp/webhook — verificação do webhook pela Meta.
// A Meta faz um GET na MESMA URL cadastrada como callback (não numa rota
// separada): por isso esta rota vive no mesmo caminho do POST, mudando só o
// método. Devolve hub.challenge só se o verify_token bater.
routerAdd('GET', '/backend/v1/whatsapp/webhook', (e) => {
  const q = e.requestInfo().query || {}
  const mode = q['hub.mode'] || ''
  const token = q['hub.verify_token'] || ''
  const challenge = q['hub.challenge'] || ''

  const expected = $secrets.get('WHATSAPP_VERIFY_TOKEN') || ''
  if (!expected) {
    $app.logger().warn('whatsapp verify', 'reason', 'WHATSAPP_VERIFY_TOKEN not set')
    return e.string(503, 'WHATSAPP_VERIFY_TOKEN não configurado')
  }
  if (mode === 'subscribe' && token === expected) {
    $app.logger().info('whatsapp verify', 'result', 'ok')
    return e.string(200, String(challenge))
  }
  $app.logger().warn('whatsapp verify', 'result', 'invalid token')
  return e.string(403, 'verify_token inválido')
})
