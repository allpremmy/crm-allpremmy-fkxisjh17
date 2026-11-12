// POST /backend/v1/contacts/import — importa contatos (planilha/contatos do WhatsApp) com deduplicação por telefone
routerAdd(
  'POST',
  '/backend/v1/contacts/import',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faça login para importar contatos.')

    const body = e.requestInfo().body || {}
    const rows = body.rows
    if (!rows || !rows.length) {
      throw new BadRequestError('Nenhum contato recebido.')
    }
    if (rows.length > 3000) {
      throw new BadRequestError('Envie no máximo 3000 contatos por vez.')
    }

    function onlyDigits(v) {
      return String(v === undefined || v === null ? '' : v).replace(/\D/g, '')
    }

    function normalizePhone(v) {
      const d = onlyDigits(v)
      if (d.length >= 12 && d.slice(0, 2) === '55') return d
      if (d.length === 11 || d.length === 10) return '55' + d
      return d
    }

    function prettyPhone(d) {
      if (d.length === 13)
        return '+55 (' + d.substr(2, 2) + ') ' + d.substr(4, 5) + '-' + d.substr(9, 4)
      if (d.length === 12)
        return '+55 (' + d.substr(2, 2) + ') ' + d.substr(4, 4) + '-' + d.substr(8, 4)
      return d
    }

    const existing = $app.findRecordsByFilter('contacts', '', '', 0, 0)
    const byPhone = {}
    const byNameOnly = {}
    for (let i = 0; i < existing.length; i++) {
      const rec = existing[i]
      const p = onlyDigits(rec.getString('phone'))
      if (p) {
        byPhone[p] = rec
        // também indexa sem o 55 inicial, para casar com números vindos do WhatsApp
        if (p.indexOf('55') === 0 && p.length > 11) byPhone[p.slice(2)] = rec
        else if (p.length >= 10) byPhone['55' + p] = rec
      } else {
        const n = rec.getString('name').trim().toLowerCase()
        if (n) byNameOnly[n] = rec
      }
    }

    const collection = $app.findCollectionByNameOrId('contacts')
    const owner = e.auth.id
    let created = 0
    let updated = 0
    let skipped = 0
    const invalid = []

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || {}
      const phone = normalizePhone(row.phone)
      const name = String(row.name || '')
        .trim()
        .slice(0, 120)
      const hasPhone = phone.length >= 12
      if (!hasPhone && !name) {
        invalid.push('linha ' + (i + 1))
        continue
      }
      try {
        let rec = hasPhone ? byPhone[phone] : byNameOnly[name.toLowerCase()]
        if (rec) {
          let changed = false
          if (name && (!rec.getString('name') || rec.getString('name').length < 3)) {
            rec.set('name', name)
            changed = true
          }
          if (hasPhone && !rec.getString('phone')) {
            rec.set('phone', prettyPhone(phone))
            changed = true
          }
          if (row.labels && !rec.getString('whatsapp_labels')) {
            rec.set('whatsapp_labels', String(row.labels).slice(0, 200))
            changed = true
          }
          if (changed) {
            $app.save(rec)
            updated++
          } else {
            skipped++
          }
          continue
        }
        rec = new Record(collection)
        rec.set('name', name || prettyPhone(phone))
        if (hasPhone) {
          rec.set('phone', prettyPhone(phone))
          rec.set('phone_digits', phone)
        }
        rec.set('source', 'whatsapp')
        rec.set('kind', 'pessoa_fisica')
        rec.set('owner', owner)
        if (row.labels) rec.set('whatsapp_labels', String(row.labels).slice(0, 200))
        if (row.city) rec.set('city', String(row.city).slice(0, 80))
        if (row.notes) rec.set('notes', String(row.notes).slice(0, 4000))
        $app.save(rec)
        if (hasPhone) byPhone[phone] = rec
        else byNameOnly[(name || '').toLowerCase()] = rec
        created++
      } catch (err) {
        invalid.push(name || prettyPhone(phone) || 'linha ' + (i + 1))
        if (invalid.length > 30) break
      }
    }

    return e.json(200, {
      ok: true,
      created: created,
      updated: updated,
      skipped: skipped,
      invalid: invalid.slice(0, 20),
      total: rows.length,
    })
  },
  $apis.requireAuth(),
)
