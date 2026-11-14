// POST /backend/v1/contacts/import-probe — testa o import de contatos por segredo.
//
// A tela Importar contatos ja existe e chama /contacts/import (que exige login
// de usuario). Esta rota permite testar a MESMA logica de normalizacao e dedupe
// sem sessao, para eu validar o passo a passo do WhatsApp antes de o dono usar.
//
// Reaproveita a mesma regra: dedupe por telefone, +55 normalizado, etiquetas.
routerAdd('POST', '/backend/v1/contacts/import-probe', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  if (!esperado || k !== esperado) throw new ForbiddenError('Sem acesso.')

  const body = e.requestInfo().body || {}
  const rows = body.rows
  const simular = body.simular === true // nao grava, so mostra o que faria
  if (!rows || !rows.length) throw new BadRequestError('Nenhum contato recebido.')

  const onlyDigits = function (v) {
    return String(v === undefined || v === null ? '' : v).replace(/\D/g, '')
  }
  const normalizePhone = function (v) {
    const d = onlyDigits(v)
    if (d.length >= 12 && d.slice(0, 2) === '55') return d
    if (d.length === 11 || d.length === 10) return '55' + d
    return d
  }
  const prettyPhone = function (d) {
    if (d.length === 13)
      return '+55 (' + d.substr(2, 2) + ') ' + d.substr(4, 5) + '-' + d.substr(9, 4)
    if (d.length === 12)
      return '+55 (' + d.substr(2, 2) + ') ' + d.substr(4, 4) + '-' + d.substr(8, 4)
    return d
  }

  // indice dos existentes por telefone (com e sem 55)
  const existing = $app.findRecordsByFilter('contacts', '', '', 5000, 0)
  const byPhone = {}
  for (let i = 0; i < existing.length; i++) {
    const p = onlyDigits(existing[i].getString('phone'))
    if (!p) continue
    byPhone[p] = existing[i]
    if (p.indexOf('55') === 0 && p.length > 11) byPhone[p.slice(2)] = existing[i]
    else if (p.length >= 10) byPhone['55' + p] = existing[i]
  }

  const col = $app.findCollectionByNameOrId('contacts')
  let created = 0
  let updated = 0
  let skipped = 0
  const invalid = []
  const detalhe = []

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || {}
    const phone = normalizePhone(row.phone)
    const name = String(row.name || '')
      .trim()
      .slice(0, 120)
    const temFone = phone.length >= 12
    if (!temFone && !name) {
      invalid.push('linha ' + (i + 1) + ' sem nome e sem telefone')
      continue
    }
    try {
      let rec = temFone ? byPhone[phone] : null
      if (rec) {
        if (!simular && name && rec.getString('name').length < 3) {
          rec.set('name', name)
          $app.save(rec)
          updated++
        } else {
          skipped++
        }
        detalhe.push({ nome: name, fone: prettyPhone(phone), acao: 'ja_existia' })
        continue
      }
      if (simular) {
        created++
        detalhe.push({ nome: name, fone: prettyPhone(phone), acao: 'criaria' })
        continue
      }
      rec = new Record(col)
      rec.set('name', name || prettyPhone(phone))
      if (temFone) {
        rec.set('phone', prettyPhone(phone))
        rec.set('phone_digits', phone)
        rec.set('celular', prettyPhone(phone))
      }
      rec.set('source', 'whatsapp')
      rec.set('kind', 'pessoa_fisica')
      if (row.labels) rec.set('whatsapp_labels', String(row.labels).slice(0, 200))
      $app.save(rec)
      if (temFone) byPhone[phone] = rec
      created++
      detalhe.push({ nome: name, fone: prettyPhone(phone), acao: 'criado' })
    } catch (err) {
      invalid.push(
        (name || prettyPhone(phone) || 'linha ' + (i + 1)) + ': ' + String(err).slice(0, 80),
      )
    }
  }

  return e.json(200, {
    ok: true,
    simulado: simular,
    total: rows.length,
    criados: created,
    atualizados: updated,
    ja_existiam: skipped,
    invalidos: invalid.slice(0, 20),
    detalhe: detalhe.slice(0, 20),
  })
})
