// Cadência: ao criar uma oportunidade, já nasce a 1ª tarefa (responder em até 5 min)
onRecordAfterCreateSuccess((e) => {
  try {
    const deal = e.record
    const stage = deal.getString('stage') || 'novo'
    if (stage === 'ganho' || stage === 'perdido') {
      return e.next()
    }
    const owner = deal.getString('owner')
    const contact = deal.getString('contact')
    const acts = $app.findCollectionByNameOrId('activities')
    const act = new Record(acts)
    act.set('title', 'Toque 1 — responder em até 5 min')
    act.set('kind', 'whatsapp')
    if (contact) act.set('contact', contact)
    act.set('deal', deal.id)
    act.set('due', new DateTime().string())
    act.set('done', false)
    act.set('notes', 'Cadência automática: primeira resposta. Uma pergunta por mensagem.')
    if (owner) act.set('owner', owner)
    $app.save(act)

    const fresh = $app.findRecordById('deals', deal.id)
    fresh.set('cadence_step', 1)
    fresh.set(
      'cadence_next_at',
      new DateTime(new Date(Date.now() + 86400000).toISOString()).string(),
    )
    $app.save(fresh)
  } catch (err) {
    $app
      .logger()
      .error(
        'cadence create failed',
        'deal',
        e.record.id,
        'err',
        String(err && err.message ? err.message : err),
      )
  }
  e.next()
}, 'deals')
