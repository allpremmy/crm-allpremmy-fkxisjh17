// GET /backend/v1/integracoes/status — estado real das integrações (WhatsApp e Tiny).
// Mostra apenas SIM/NÃO dos segredos e a URL do webhook; nunca o valor.
routerAdd(
  'GET',
  '/backend/v1/integracoes/status',
  (e) => {
    const waToken = !!($secrets.get('WHATSAPP_TOKEN') || '')
    const waPhone = !!($secrets.get('WHATSAPP_PHONE_NUMBER_ID') || '')
    const waVerify = !!($secrets.get('WHATSAPP_VERIFY_TOKEN') || '')
    const tinyToken = !!($secrets.get('TINY_API_TOKEN') || '')

    // última sincronização bem-sucedida com o Tiny
    let lastSync = ''
    let syncedProducts = 0
    try {
      const rows = $app.findRecordsByFilter('products', 'tiny_id != ""', '-tiny_synced_at', 1, 0)
      if (rows.length) {
        lastSync = rows[0].getString('tiny_synced_at')
        const all = $app.findRecordsByFilter('products', 'tiny_id != ""', '', 1000, 0)
        syncedProducts = all.length
      }
    } catch (_) {}

    // contatos que chegaram pelo WhatsApp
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
        contacts: waContacts,
        inboundMessages: waInbound,
      },
      tiny: {
        ready: tinyToken,
        hasToken: tinyToken,
        lastSync: lastSync,
        syncedProducts: syncedProducts,
      },
    })
  },
  $apis.requireAuth(),
)
