// Sincroniza o CONTATO quando a conta de revendedor é aprovada ou recusada.
// Antes, aprovar só mudava o preço no app: o contato continuava
// "pessoa_fisica" e o funil não sabia que ele virou lojista. O time de vendas
// não enxergava o cliente B2B na tela de Contatos.
onRecordAfterUpdateSuccess((e) => {
  try {
    const antes = e.record.original()
    const eraAprovado = antes ? antes.getBool('tier_approved') : false
    const aprovado = e.record.getBool('tier_approved')
    if (eraAprovado === aprovado) return e.next()

    const telefone = String(e.record.getString('phone') || '').replace(/\D/g, '')
    const email = String(e.record.getString('email') || '').toLowerCase()
    if (!telefone && !email) return e.next()

    let contato = null
    try {
      if (telefone) {
        contato = $app.findFirstRecordByFilter('contacts', 'phone_digits = {:d}', { d: telefone })
      }
    } catch (_) {
      contato = null
    }
    if (!contato && email) {
      try {
        contato = $app.findFirstRecordByFilter('contacts', 'email = {:e}', { e: email })
      } catch (_) {
        contato = null
      }
    }
    if (!contato) return e.next()

    if (aprovado) {
      contato.set('kind', 'loja_revenda')
      contato.set('tipo', 'cliente')
      const empresa = e.record.getString('company')
      if (empresa && !contato.getString('company')) contato.set('company', empresa.slice(0, 120))
      const doc = e.record.getString('doc')
      if (doc && !contato.getString('doc')) contato.set('doc', doc.slice(0, 30))
    } else {
      contato.set('kind', 'pessoa_fisica')
    }
    $app.save(contato)
  } catch (err) {
    $app
      .logger()
      .warn('sync contato revenda falhou', 'err', String(err && err.message ? err.message : err))
  }
  e.next()
}, 'users')
