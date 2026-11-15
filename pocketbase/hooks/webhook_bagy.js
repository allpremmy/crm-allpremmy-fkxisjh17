// POST /backend/v1/webhooks/bagy — recebe o evento de pedido aprovado da Bagy.
//
// POR QUE EXISTE: o evento `purchase` do GA4 falha quando o pagamento e Pix,
// boleto ou 3DS — o cliente sai para o dominio do banco e a pagina morre com
// o evento. A solucao e o servidor receber o aviso de pedido pago e enviar
// para o GA4 pelo Measurement Protocol, que nao depende da aba aberta.
//
// ESTA ROTA AINDA NAO ENVIA NADA AO GA4. Ela apenas RECEBE e GRAVA o payload
// numa colecao de log, para eu conferir o formato real antes de ligar a
// integracao. E o passo seguro: primeiro ver o dado chegar, depois agir.
//
// SEGURANCA: exige a chave em ?k= (ou header X-Bagy-Token). Sem ela, 401.
routerAdd('POST', '/backend/v1/webhooks/bagy', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Bagy-Token') || '')
  const esperado = $secrets.get('BAGY_WEBHOOK_SECRET') || ''
  if (!esperado || k !== esperado) {
    throw new UnauthorizedError('Token invalido.')
  }

  const body = e.requestInfo().body || {}
  const evento = String(
    body.event || body.evento || body.type || body.topic || body.action || 'desconhecido',
  ).slice(0, 60)

  // grava o payload cru para eu ver o formato real
  try {
    const col = $app.findCollectionByNameOrId('webhook_log')
    const rec = new Record(col)
    rec.set('origem', 'bagy')
    rec.set('evento', evento)
    rec.set('payload', JSON.stringify(body).slice(0, 20000))
    try {
      rec.set('recebido_em', new DateTime().string())
    } catch (_) {}
    $app.save(rec)
  } catch (err) {
    // se a colecao nao existir, ao menos registra no log do servidor
    $app.logger().warn('webhook bagy sem colecao', 'err', String(err).slice(0, 150))
    $app.logger().info('payload bagy', 'body', JSON.stringify(body).slice(0, 1500))
  }

  // responde 200 rapido: a Bagy pode reenviar se demorar ou falhar
  return e.json(200, { ok: true, recebido: true, evento: evento })
})
