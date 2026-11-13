// POST /backend/v1/whatsapp/webhook — recebe eventos da WhatsApp Cloud API (Meta).
// Cliente que manda mensagem entra no CRM na hora: contato + oportunidade no funil.
// A Meta exige resposta 200 em segundos, então tudo aqui é síncrono e curto.
routerAdd('POST', '/backend/v1/whatsapp/webhook', (e) => {
  // Proteção: se WHATSAPP_WEBHOOK_SECRET estiver configurado, a URL precisa
  // chegar com ?t=<segredo> (a Meta aceita query string na URL de callback).
  // Sem isso o endpoint seria público e qualquer um criaria contatos falsos.
  const gate = $secrets.get('WHATSAPP_WEBHOOK_SECRET') || ''
  if (gate) {
    const q = e.requestInfo().query || {}
    const given = String(q.t || '')
    // comparação de tamanho fixo para não vazar o segredo pelo tempo de resposta
    let diff = given.length === gate.length ? 0 : 1
    const len = Math.min(given.length, gate.length)
    for (let i = 0; i < len; i++) {
      diff = diff | (given.charCodeAt(i) ^ gate.charCodeAt(i))
    }
    if (diff !== 0) {
      $app.logger().warn('whatsapp webhook blocked', 'reason', 'bad or missing token')
      return e.json(403, { ok: false })
    }
  }

  // Assinatura da Meta: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(corpo bruto, App Secret).
  // Sem isso, quem descobrisse a URL criaria contatos falsos no CRM.
  // Só é exigida quando WHATSAPP_APP_SECRET está configurado (a Meta não assina
  // quando o app está em modo de teste com o número de teste).
  const appSecret = $secrets.get('WHATSAPP_APP_SECRET') || ''
  const rawBody = e.request.body || ''
  if (appSecret) {
    const header =
      e.request.header.get('X-Hub-Signature-256') ||
      e.request.header.get('x-hub-signature-256') ||
      ''
    let ok = false
    const prefix = 'sha256='
    if (header.length === prefix.length + 64 && header.slice(0, prefix.length) === prefix) {
      const mac = $security.hs256(rawBody, appSecret)
      let diff = 0
      for (let i = 0; i < mac.length; i++) {
        diff = diff | (mac.charCodeAt(i) ^ header.charCodeAt(prefix.length + i))
      }
      ok = diff === 0
    }
    if (!ok) {
      $app.logger().warn('whatsapp webhook blocked', 'reason', 'bad signature')
      return e.json(403, { ok: false })
    }
  }

  const body = e.requestInfo().body || {}

  const entries = body.entry || []
  const nowIso = new DateTime().string()
  let saved = 0
  let createdContacts = 0
  let createdDeals = 0
  const notes = []

  for (let i = 0; i < entries.length; i++) {
    const changes = entries[i].changes || []
    for (let j = 0; j < changes.length; j++) {
      const value = changes[j].value || {}
      const profileName = {}
      const contactsMeta = value.contacts || []
      for (let k = 0; k < contactsMeta.length; k++) {
        const waId = String(contactsMeta[k].wa_id || '')
        if (waId)
          profileName[waId] = contactsMeta[k].profile ? contactsMeta[k].profile.name || '' : ''
      }

      // status de entrega/leitura de mensagens que nós enviamos
      const statuses = value.statuses || []
      for (let s = 0; s < statuses.length; s++) {
        const st = statuses[s]
        if (!st.id) continue
        try {
          const rec = $app.findFirstRecordByFilter('wa_messages', 'wa_message_id = {:id}', {
            id: String(st.id),
          })
          const map = { sent: 'enviada', delivered: 'entregue', read: 'lida', failed: 'erro' }
          const next = map[st.status]
          if (next && rec.getString('status') !== next) {
            rec.set('status', next)
            if (st.status === 'failed' && st.errors && st.errors[0]) {
              rec.set(
                'error',
                String(st.errors[0].title || st.errors[0].message || '').slice(0, 300),
              )
            }
            $app.save(rec)
          }
        } catch (_) {}
      }

      const messages = value.messages || []
      for (let m = 0; m < messages.length; m++) {
        const msg = messages[m]
        const from = String(msg.from || '')
        if (!from) continue

        // ignora duplicata (a Meta reenvia o evento se não receber 200)
        if (msg.id) {
          try {
            $app.findFirstRecordByFilter('wa_messages', 'wa_message_id = {:id}', {
              id: String(msg.id),
            })
            continue
          } catch (_) {}
        }

        const waName = profileName[from] || ''
        const digitsFrom = from.replace(/\D/g, '')
        const pretty =
          digitsFrom.length >= 12
            ? '+' +
              digitsFrom.slice(0, 2) +
              ' (' +
              digitsFrom.slice(2, 4) +
              ') ' +
              digitsFrom.slice(4, digitsFrom.length - 4) +
              '-' +
              digitsFrom.slice(-4)
            : '+' + digitsFrom

        // ---- contato: procura pelos dígitos do telefone, senão cria ----
        let contact = null
        const variants = [digitsFrom]
        if (digitsFrom.indexOf('55') === 0 && digitsFrom.length > 11) {
          variants.push(digitsFrom.slice(2))
        } else if (digitsFrom.length >= 10) {
          variants.push('55' + digitsFrom)
        }
        for (let v = 0; v < variants.length; v++) {
          try {
            contact = $app.findFirstRecordByFilter('contacts', 'phone_digits = {:d}', {
              d: variants[v],
            })
            break
          } catch (_) {
            contact = null
          }
        }
        if (!contact) {
          try {
            const col = $app.findCollectionByNameOrId('contacts')
            contact = new Record(col)
            contact.set('name', waName || pretty)
            contact.set('phone', pretty)
            contact.set('phone_digits', digitsFrom)
            contact.set('source', 'whatsapp')
            contact.set('kind', 'pessoa_fisica')
            $app.save(contact)
            createdContacts++
          } catch (err) {
            notes.push('contato: ' + String(err && err.message ? err.message : err))
          }
        }

        // ---- texto da mensagem ----
        let text = ''
        let kind = 'outro'
        let mediaId = ''
        if (msg.text) {
          text = String(msg.text.body || '')
          kind = 'texto'
        } else if (msg.image) {
          text = msg.image.caption || '[imagem]'
          kind = 'imagem'
          mediaId = String(msg.image.id || '')
        } else if (msg.audio) {
          text = '[áudio]'
          kind = 'audio'
          mediaId = String(msg.audio.id || '')
        } else if (msg.video) {
          text = msg.video.caption || '[vídeo]'
          kind = 'video'
          mediaId = String(msg.video.id || '')
        } else if (msg.document) {
          text = msg.document.filename || '[documento]'
          kind = 'documento'
          mediaId = String(msg.document.id || '')
        } else if (msg.location) {
          text = '[localização]'
          kind = 'local'
        } else if (msg.button) {
          text = String(msg.button.text || '[botão]')
          kind = 'texto'
        } else if (msg.interactive) {
          const it = msg.interactive
          text =
            (it.button_reply && it.button_reply.title) ||
            (it.list_reply && it.list_reply.title) ||
            '[interação]'
          kind = 'texto'
        }

        // ---- oportunidade: reaproveita a aberta do contato, senão cria no estágio "novo" ----
        let deal = null
        if (contact) {
          try {
            deal = $app.findFirstRecordByFilter(
              'deals',
              'contact = {:c} && stage != "ganho" && stage != "perdido"',
              { c: contact.id },
            )
          } catch (_) {
            deal = null
          }
          if (!deal) {
            try {
              const dcol = $app.findCollectionByNameOrId('deals')
              deal = new Record(dcol)
              const label = (contact.getString('name') || pretty).slice(0, 100)
              deal.set('title', 'WhatsApp — ' + label)
              deal.set('contact', contact.id)
              deal.set('stage', 'novo')
              deal.set('channel', 'whatsapp')
              deal.set('value', 0)
              deal.set('wa_phone', digitsFrom)
              $app.save(deal)
              createdDeals++
            } catch (err) {
              notes.push('deals: ' + String(err && err.message ? err.message : err))
              deal = null
            }
          }
        }

        // ---- grava a mensagem ----
        try {
          const col = $app.findCollectionByNameOrId('wa_messages')
          const rec = new Record(col)
          if (contact) rec.set('contact', contact.id)
          if (deal) rec.set('deal', deal.id)
          rec.set('phone', pretty)
          rec.set('direction', 'recebida')
          rec.set('body', text.slice(0, 4000))
          rec.set('kind', kind)
          if (msg.id) rec.set('wa_message_id', String(msg.id))
          rec.set('status', 'recebida')
          if (mediaId) rec.set('media_id', mediaId)
          if (deal && deal.getString('owner')) rec.set('owner', deal.getString('owner'))
          $app.save(rec)
          saved++
        } catch (err) {
          notes.push('mensagem: ' + String(err && err.message ? err.message : err))
        }

        // ---- atualiza o contato e a oportunidade ----
        if (contact) {
          try {
            contact.set('wa_last_in_at', nowIso)
            contact.set('wa_last_text', text.slice(0, 400))
            contact.set('wa_unread', (contact.getInt('wa_unread') || 0) + 1)
            if (!contact.getString('source')) contact.set('source', 'whatsapp')
            $app.save(contact)
          } catch (_) {}
        }
        if (deal) {
          try {
            deal.set('first_contact_at', nowIso)
            deal.set('cadence_paused', true) // cliente falou: a cadência automática para
            deal.set('touch_count', (deal.getInt('touch_count') || 0) + 1)
            $app.save(deal)
          } catch (_) {}
        }
      }
    }
  }

  return e.json(200, {
    ok: true,
    messages: saved,
    contacts: createdContacts,
    deals: createdDeals,
    notes: notes.slice(0, 5),
  })
})
