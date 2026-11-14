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

    // ---- índice de deduplicação ----
    // Aprendizado da base real (14/11/2026): a agenda do celular traz o MESMO
    // número em duas grafias — com e sem o nono dígito (formato pré-2016).
    // Ex.: "Adriana Cunhada" (8587991778) e "Adriana" (85987991778) são a
    // mesma pessoa. Comparar só o texto do telefone criava duplicata todo dia.
    // Aqui o índice guarda a forma canônica: só DDD + número, sem o 55, e o
    // celular sempre com o nono dígito.
    function canonico(v) {
      let d = onlyDigits(v)
      if (d.indexOf('55') === 0 && d.length >= 12) d = d.slice(2)
      // Com 10 dígitos: DDD + 8. Celular é o que começa com 6,7,8 ou 9
      // (fixo começa com 2,3,4,5). Todo celular brasileiro hoje tem o nono
      // dígito 9 no início, então a forma canônica ACRESCENTA esse 9.
      // Erro que isto corrige: antes eu devolvia o número como estava quando
      // já começava com 9, e aí "8597997458" não casava com "85997997458".
      if (d.length === 10) {
        const p = d.charAt(2)
        if (p === '6' || p === '7' || p === '8' || p === '9') {
          return d.slice(0, 2) + '9' + d.slice(2)
        }
        return d
      }
      return d
    }

    const existing = $app.findRecordsByFilter('contacts', '', '', 0, 0)
    const byPhone = {}
    const byNameOnly = {}
    const byNamePhone = {}
    for (let i = 0; i < existing.length; i++) {
      const rec = existing[i]
      const p = onlyDigits(rec.getString('phone_digits') || rec.getString('phone'))
      const nomeChave = String(rec.getString('name') || '')
        .trim()
        .toLowerCase()
      if (p) {
        byPhone[p] = rec
        byPhone[canonico(p)] = rec
        // também indexa sem o 55 inicial, para casar com números vindos do WhatsApp
        if (p.indexOf('55') === 0 && p.length > 11) byPhone[p.slice(2)] = rec
        else if (p.length >= 10) byPhone['55' + p] = rec
        if (nomeChave) byNamePhone[nomeChave + '|' + canonico(p)] = rec
      } else {
        if (nomeChave) byNameOnly[nomeChave] = rec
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
        // procura o mesmo número em qualquer grafia antes de criar
        let rec = null
        if (hasPhone) {
          rec = byPhone[phone] || byPhone[canonico(phone)]
        }
        // segundo teste: mesmo nome E mesmo telefone canônico
        if (!rec && hasPhone && name) {
          const k = name.trim().toLowerCase() + '|' + canonico(phone)
          if (byNamePhone[k]) rec = byNamePhone[k]
        }
        if (!rec && !hasPhone) rec = byNameOnly[name.toLowerCase()]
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
        rec.set('kind', row.kind === 'loja_revenda' ? 'loja_revenda' : 'pessoa_fisica')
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
