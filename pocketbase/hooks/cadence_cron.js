// Cadência automática de follow-up — roda de hora em hora (UTC)
// Toques: 1) 5 min (criado junto com a oportunidade) 2) 24 h 3) 3 d 4) 7 d 5) 15 d 6) 30 d (encerramento)
cronAdd('crm_cadencia', '0 * * * *', () => {
  const STEPS = [
    {
      n: 1,
      wait: 0,
      title: 'Toque 1 — responder em até 5 min',
      kind: 'whatsapp',
      msg: 'Oi, [nome]! Aqui é da AllPremmy. Você procura peça para alguma ocasião específica?',
    },
    {
      n: 2,
      wait: 1,
      title: 'Toque 2 — opções no tamanho',
      kind: 'whatsapp',
      msg: 'Separei duas opções no seu tamanho. Quer que eu mande as fotos?',
    },
    {
      n: 3,
      wait: 3,
      title: 'Toque 3 — foto/look',
      kind: 'whatsapp',
      msg: 'Essa combinação é a mais pedida deste mês.',
    },
    {
      n: 4,
      wait: 7,
      title: 'Toque 4 — reserva e entrega',
      kind: 'whatsapp',
      msg: 'Ainda consigo reservar a peça para você. Prefere retirar na loja ou receber em casa?',
    },
    {
      n: 5,
      wait: 15,
      title: 'Toque 5 — reposição',
      kind: 'whatsapp',
      msg: 'Chegou reposição do que você viu.',
    },
    {
      n: 6,
      wait: 30,
      title: 'Toque 6 — encerramento',
      kind: 'whatsapp',
      msg: 'Encerro seu atendimento por aqui. Posso saber o que faltou para fechar?',
    },
  ]

  try {
    const nowMs = Date.now()
    const open = $app.findRecordsByFilter(
      'deals',
      'stage != "ganho" && stage != "perdido" && (cadence_paused = false || cadence_paused = null) && cadence_next_at != ""',
      'cadence_next_at',
      500,
      0,
    )
    let created = 0
    let lost = 0
    for (let i = 0; i < open.length; i++) {
      const deal = open[i]
      try {
        const nextAt = deal.getDateTime('cadence_next_at')
        if (!nextAt || nextAt.isZero()) continue
        if (nextAt.unix() * 1000 > nowMs) continue

        const current = deal.getInt('cadence_step') || 1
        const stage = deal.getString('stage') || 'novo'

        // passo 6 já feito e ainda sem resposta: encerra como perdido por silêncio
        if (current >= 6) {
          if (stage === 'novo' || stage === 'contato') {
            deal.set('stage', 'perdido')
            deal.set('loss_reason', 'silencio')
            deal.set('cadence_next_at', '')
            $app.save(deal)
            lost++
          } else {
            deal.set('cadence_next_at', '')
            $app.save(deal)
          }
          continue
        }

        const next = STEPS[current]
        if (!next) continue

        const acts = $app.findCollectionByNameOrId('activities')
        const act = new Record(acts)
        act.set('title', next.title)
        act.set('kind', next.kind)
        const contact = deal.getString('contact')
        if (contact) act.set('contact', contact)
        act.set('deal', deal.id)
        act.set('due', new DateTime().string())
        act.set('done', false)
        act.set('notes', next.msg)
        const owner = deal.getString('owner')
        if (owner) act.set('owner', owner)
        $app.save(act)

        const after = STEPS[current + 1]
        const days = after ? after.wait - next.wait : 30
        deal.set('cadence_step', next.n)
        deal.set(
          'cadence_next_at',
          new DateTime(new Date(Date.now() + days * 86400000).toISOString()).string(),
        )
        $app.save(deal)
        created++
      } catch (err) {
        $app
          .logger()
          .error(
            'cadence step failed',
            'deal',
            deal.id,
            'err',
            String(err && err.message ? err.message : err),
          )
      }
    }
    if (created || lost) {
      $app.logger().info('cadence run', 'tasks', String(created), 'lost', String(lost))
    }
  } catch (err) {
    $app.logger().error('cadence job failed', 'err', String(err && err.message ? err.message : err))
  }
})
