// GET /backend/v1/whatsapp/status — diz à interface se o WhatsApp está ligado
// e qual URL o usuário deve colar no painel da Meta.
routerAdd(
  'GET',
  '/backend/v1/whatsapp/status',
  (e) => {
    const hasToken = !!($secrets.get('WHATSAPP_TOKEN') || '')
    const hasPhoneId = !!($secrets.get('WHATSAPP_PHONE_NUMBER_ID') || '')
    const hasVerify = !!($secrets.get('WHATSAPP_VERIFY_TOKEN') || '')
    return e.json(200, {
      ready: hasToken && hasPhoneId && hasVerify,
      hasToken: hasToken,
      hasPhoneId: hasPhoneId,
      hasVerify: hasVerify,
      webhookUrl: e.request.host
        ? 'https://' + e.request.host + '/backend/v1/whatsapp/webhook'
        : '/backend/v1/whatsapp/webhook',
    })
  },
  $apis.requireAuth(),
)
