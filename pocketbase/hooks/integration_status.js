// GET /backend/v1/integracoes/status — estado real das integrações (WhatsApp e Tiny).
// Mostra apenas SIM/NÃO dos segredos e a URL do webhook; nunca o valor.
routerAdd(
  'GET',
  '/backend/v1/integracoes/status',
  (e) => {
    const waToken = !!($secrets.get('WHATSAPP_TOKEN') || '')
    const waPhone = !!($secrets.get('WHATSAPP_PHONE_NUMBER_ID') || '')
    const waVerify = !!($secrets.get('WHATSAPP_VERIFY_TOKEN') || '')

    const v2Token = !!($secrets.get('TINY_API_TOKEN') || '')
    const clientId = !!($secrets.get('TINY_CLIENT_ID') || '')
    const clientSecret = !!($secrets.get('TINY_CLIENT_SECRET') || '')

    // conexão OAuth v3 salva
    let oauthConnected = false
    let oauthExpires = ''
    let tinyError = ''
    let tinyMode = ''
    try {
      const rec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
      oauthConnected = !!rec.getString('access_token')
      oauthExpires = rec.getString('expires_at')
      tinyError = rec.getString('last_error')
      tinyMode = rec.getString('mode')
    } catch (_) {}

    // última sincronização
    let lastSync = ''
    let syncedProducts = 0
    try {
      const rows = $app.findRecordsByFilter(
        'products',
        'tiny_synced_at != ""',
        '-tiny_synced_at',
        1,
        0,
      )
      if (rows.length) {
        lastSync = rows[0].getString('tiny_synced_at')
        syncedProducts = $app.countRecords('products', 'tiny_synced_at != ""')
      }
    } catch (_) {}

    let waContacts = 0
    let waInbound = 0
    try {
      waContacts = $app.countRecords('contacts', 'source = "whatsapp"')
    } catch (_) {}
    try {
      waInbound = $app.countRecords('wa_messages', 'direction = "recebida"')
    } catch (_) {}

    const host = e.request.host || ''
    const gate = $secrets.get('WHATSAPP_WEBHOOK_SECRET') || ''
    let hookUrl = host ? 'https://' + host + '/backend/v1/whatsapp/webhook' : ''
    if (hookUrl && gate) hookUrl = hookUrl + '?t=' + gate

    return e.json(200, {
      whatsapp: {
        ready: waToken && waPhone && waVerify,
        hasToken: waToken,
        hasPhoneNumberId: waPhone,
        hasVerifyToken: waVerify,
        hasWebhookSecret: !!gate,
        webhookUrl: hookUrl,
        verifyToken: $secrets.get('WHATSAPP_VERIFY_TOKEN') || '',
        contacts: waContacts,
        inboundMessages: waInbound,
      },
      tiny: {
        ready: oauthConnected || v2Token,
        mode: oauthConnected ? 'v3' : v2Token ? 'v2' : '',
        connected: oauthConnected,
        expiresAt: oauthExpires,
        hasClientId: clientId,
        hasClientSecret: clientSecret,
        canConnectV3: clientId && clientSecret,
        hasV2Token: v2Token,
        lastSync: lastSync,
        syncedProducts: syncedProducts,
        lastError: tinyError,
        callbackUrl: host ? 'https://' + host + '/backend/v1/tiny/callback' : '',
      },
    })
  },
  $apis.requireAuth(),
)
