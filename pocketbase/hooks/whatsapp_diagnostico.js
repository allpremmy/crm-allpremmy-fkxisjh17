// GET /backend/v1/whatsapp/diagnostico — testa de verdade a conexão com a Meta.
// Confere os segredos, chama o Graph API com o token e diz exatamente o que falhou,
// para não ficar no achismo de "não conectou".
routerAdd(
  'GET',
  '/backend/v1/whatsapp/diagnostico',
  (e) => {
    if (e.auth && e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('Apenas administradores.')
    }

    const token = $secrets.get('WHATSAPP_TOKEN') || ''
    const phoneId = $secrets.get('WHATSAPP_PHONE_NUMBER_ID') || ''
    const verify = $secrets.get('WHATSAPP_VERIFY_TOKEN') || ''
    const gate = $secrets.get('WHATSAPP_WEBHOOK_SECRET') || ''

    const out = {
      segredos: {
        token: !!token,
        phoneNumberId: !!phoneId,
        verifyToken: !!verify,
        webhookSecret: !!gate,
      },
      graph: { ok: false, detalhe: '' },
      numero: { ok: false, detalhe: '' },
      webhook: { url: '', pronto: false },
    }

    const host = e.request.host || ''
    out.webhook.url = host ? 'https://' + host + '/backend/v1/whatsapp/webhook' : ''
    out.webhook.pronto = !!(token && phoneId && verify)

    const lerJson = function (res) {
      let data = res.json
      if (!data) {
        try {
          data = JSON.parse(new TextDecoder('utf-8').decode(res.body))
        } catch (_) {
          data = null
        }
      }
      return data
    }

    if (token) {
      try {
        const r = $http.send({
          url: 'https://graph.facebook.com/v21.0/me?fields=id,name',
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token },
          timeout: 20,
        })
        const d = lerJson(r)
        if (r.status === 200 && d && d.id) {
          out.graph.ok = true
          out.graph.detalhe = 'Token válido (app ' + String(d.id) + ')'
        } else {
          out.graph.detalhe =
            d && d.error
              ? String(d.error.message || '') +
                (d.error.code ? ' [código ' + d.error.code + ']' : '')
              : 'HTTP ' + r.status
        }
      } catch (err) {
        out.graph.detalhe =
          'Sem saída para graph.facebook.com: ' + String(err && err.message ? err.message : err)
      }
    } else {
      out.graph.detalhe = 'Sem WHATSAPP_TOKEN'
    }

    if (token && phoneId) {
      try {
        const r = $http.send({
          url:
            'https://graph.facebook.com/v21.0/' +
            encodeURIComponent(phoneId) +
            '?fields=display_phone_number,verified_name,quality_rating',
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token },
          timeout: 20,
        })
        const d = lerJson(r)
        if (r.status === 200 && d && d.id) {
          out.numero.ok = true
          out.numero.detalhe =
            String(d.display_phone_number || '') +
            ' · ' +
            String(d.verified_name || 'sem nome') +
            (d.quality_rating ? ' · qualidade ' + String(d.quality_rating) : '')
        } else {
          out.numero.detalhe =
            d && d.error
              ? String(d.error.message || '') +
                (d.error.code ? ' [código ' + d.error.code + ']' : '')
              : 'HTTP ' + r.status
        }
      } catch (err) {
        out.numero.detalhe =
          'Falha ao consultar o número: ' + String(err && err.message ? err.message : err)
      }
    } else {
      out.numero.detalhe = !phoneId ? 'Sem WHATSAPP_PHONE_NUMBER_ID' : 'Sem token para consultar'
    }

    try {
      out.mensagensRecebidas = $app.countRecords('wa_messages', 'direction = "recebida"')
      out.contatosWhatsapp = $app.countRecords('contacts', 'source = "whatsapp"')
    } catch (_) {}

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
