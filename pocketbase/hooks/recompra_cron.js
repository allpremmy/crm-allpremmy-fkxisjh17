// Régua de recompra e reativação — roda todo dia às 11:00 UTC (08:00 de Brasília),
// quando a loja abre e alguém pode responder.
// 1) TOQUE DE RECOMPRA: quando o prazo do produto vence, cria tarefa com a
//    mensagem certa. São 3 toques, espaçados, e depois entra em reativação.
// 2) REATIVAÇÃO: cliente sem compra há 180 dias entra na fila uma vez.
cronAdd('crm_recompra', '0 11 * * *', () => {
  const nowMs = Date.now()

  const atrasado = function (rec, campo) {
    const dt = rec.getDateTime(campo)
    if (!dt || dt.isZero()) return false
    return dt.unix() * 1000 <= nowMs
  }

  const criarTarefa = function (titulo, contato, dono, texto, tipo) {
    const acts = $app.findCollectionByNameOrId('activities')
    const act = new Record(acts)
    act.set('title', titulo.slice(0, 160))
    if (contato) act.set('contact', contato)
    act.set('kind', tipo || 'tarefa')
    act.set('due', new DateTime().string())
    act.set('done', false)
    act.set('notes', texto)
    if (dono) act.set('owner', dono)
    $app.save(act)
  }

  // ---------- 1) recompra ----------
  let recompra = 0
  let reativacao = 0
  try {
    const fila = $app.findRecordsByFilter(
      'contacts',
      'recompra_next_at != "" && recompra_paused != true',
      'recompra_next_at',
      200,
      0,
    )
    for (let i = 0; i < fila.length; i++) {
      const c = fila[i]
      try {
        if (!atrasado(c, 'recompra_next_at')) continue

        const nome = c.getString('name').split(' ')[0] || 'cliente'
        const step = c.getInt('recompra_step') || 0
        const dono = c.getString('owner')
        const segmento = c.getString('segment') || ''

        if (step === 0) {
          criarTarefa(
            'Recompra — ' + nome,
            c.id,
            dono,
            'Oi, ' +
              nome +
              '! Faz um tempo que você levou seu perfume. Chegou novidade na mesma linha — quer que eu te mande as opções?',
            'recompra',
          )
          c.set('recompra_step', 1)
          c.set(
            'recompra_next_at',
            new DateTime(new Date(Date.now() + 10 * 86400000).toISOString()).string(),
          )
          $app.save(c)
          recompra++
        } else if (step === 1) {
          criarTarefa(
            'Recompra 2 — ' + nome,
            c.id,
            dono,
            'Segunda tentativa: mande foto do perfume e o preço. Uma pergunta só: "te separo um?".',
            'recompra',
          )
          c.set('recompra_step', 2)
          c.set(
            'recompra_next_at',
            new DateTime(new Date(Date.now() + 20 * 86400000).toISOString()).string(),
          )
          $app.save(c)
          recompra++
        } else {
          criarTarefa(
            'Recompra 3 — ' + nome,
            c.id,
            dono,
            'Última tentativa da régua: condição de retorno (brinde ou frete). Se não responder, pausa por 180 dias.',
            'recompra',
          )
          c.set('recompra_step', 3)
          c.set('recompra_paused', true)
          c.set('recompra_next_at', '')
          $app.save(c)
          recompra++
        }
      } catch (err) {
        $app
          .logger()
          .error(
            'recompra falhou',
            'contact',
            c.id,
            'err',
            String(err && err.message ? err.message : err),
          )
      }
    }
  } catch (err) {
    $app.logger().error('recompra job', 'err', String(err && err.message ? err.message : err))
  }

  // ---------- 2) reativação (180+ dias sem comprar) ----------
  try {
    const limite = new Date(Date.now() - 180 * 86400000).toISOString()
    const inativos = $app.findRecordsByFilter(
      'contacts',
      'last_purchase_at != "" && last_purchase_at < {:l} && recompra_paused != true && recompra_step = 0',
      '-last_purchase_at',
      100,
      0,
      { l: limite.slice(0, 19).replace('T', ' ') },
    )
    for (let i = 0; i < inativos.length; i++) {
      const c = inativos[i]
      try {
        const nome = c.getString('name').split(' ')[0] || 'cliente'
        criarTarefa(
          'Reativação — ' + nome,
          c.id,
          c.getString('owner'),
          'Cliente sem comprar há mais de 6 meses. Abordagem: novidade da coleção, uma pergunta, sem desconto de cara.',
          'reativacao',
        )
        c.set('recompra_step', 3)
        c.set('recompra_paused', true)
        $app.save(c)
        reativacao++
      } catch (_) {}
    }
  } catch (err) {
    $app.logger().error('reativacao job', 'err', String(err && err.message ? err.message : err))
  }

  if (recompra || reativacao) {
    $app
      .logger()
      .info('regua recompra', 'recompra', String(recompra), 'reativacao', String(reativacao))
  }
})
