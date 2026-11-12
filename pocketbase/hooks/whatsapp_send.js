// POST /backend/v1/whatsapp/send — responde o cliente pela WhatsApp Cloud API.
// Grava a mensagem em wa_messages com status enviada (ou erro, se a Meta recusar).
routerAdd(
  'POST',
  '/backend/v1/whatsapp/send',
  (e) => {
    const body = e.requestInfo().body || {}
    const contactId = String(body.contact || '')
    const text = String(body.body || '').trim()
    if (!contactId) throw new BadRequestError('Informe o contato.')
    if (!text) throw new BadRequestError('A mensagem está vazia.')
    if (text.length > 4000) throw new BadRequestError('Mensagem longa demais (máx. 4000).')

    const token = $secrets.get('WHATSAPP_TOKEN') || ''
    const phoneId = $secrets.get('WHATSAPP_PHONE_NUMBER_ID') || ''
    if (!token || !phoneId) {
      throw new BadRequestError(
        'WhatsApp ainda não está ligado. Salve os segredos WHATSAPP_TOKEN e WHATSAPP_PHONE_NUMBER_ID.',
      )
    }

    const contact = $app.findRecordById('contacts', contactId)
    let digits = String(contact.getString('phone_digits') || '').replace(/\D/g, '')
    if (!digits) digits = String(contact.getString('phone') || '').replace(/\D/g, '')
    if (digits.length < 10) throw new BadRequestError('O contato não tem um WhatsApp válido.')
    if (digits.indexOf('55') !== 0) digits = '55' + digits

    const res = $http.send({
      url: 'https://graph.facebook.com/v21.0/' + phoneId + '/messages',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: digits,
        type: 'text',
        text: { preview_url: false, body: text },
      }),
      timeout: 25,
    })

    let data = res.json
    if (!data) {
      try {
        data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
      } catch (_) {
        data = null
      }
    }

    const okSend =
      res.status >= 200 && res.status < 300 && data && data.messages && data.messages[0]
    const col = $app.findCollectionByNameOrId('wa_messages')
    const rec = new Record(col)
    rec.set('contact', contactId)
    try {
      const deal = $app.findFirstRecordByFilter(
        'deals',
        'contact = {:c} && stage != "ganho" && stage != "perdido"',
        { c: contactId },
      )
      rec.set('deal', deal.id)
      if (deal.getString('owner')) rec.set('owner', deal.getString('owner'))
    } catch (_) {}
    rec.set('phone', contact.getString('phone'))
    rec.set('direction', 'enviada')
    rec.set('body', text.slice(0, 4000))
    rec.set('kind', 'texto')

    if (okSend) {
      rec.set('wa_message_id', String(data.messages[0].id || ''))
      rec.set('status', 'enviada')
    } else {
      const detail =
        data && data.error
          ? String(data.error.message || data.error.error_user_msg || 'falha no envio')
          : 'falha no envio (HTTP ' + res.status + ')'
      rec.set('status', 'erro')
      rec.set('error', detail.slice(0, 300))
    }
    $app.save(rec)

    // responder zera o contador de não lidas
    try {
      contact.set('wa_unread', 0)
      $app.save(contact)
    } catch (_) {}

    if (!okSend) {
      const msg =
        data && data.error
          ? String(data.error.error_user_msg || data.error.message || 'A Meta recusou o envio.')
          : 'A Meta recusou o envio.'
      throw new BadRequestError(msg)
    }

    return e.json(200, {
      ok: true,
      id: rec.id,
      wa_message_id: rec.getString('wa_message_id'),
    })
  },
  $apis.requireAuth(),
)
