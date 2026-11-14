// 0025 — fecho da deduplicação e normalização final.
// 1) Contatos que ficaram sem o 55 no phone_digits (18 casos): o app e o
//    WhatsApp casam por telefone com 55, então esses não eram encontrados.
// 2) O caso "Amor" x "Girlene": mesmo número em grafias diferentes, um deles
//    com 10 dígitos e outro com 11 no phone_digits — a 0024 não pegou porque
//    a normalização de um dos lados falhou.
migrate(
  (app) => {
    const canon = function (v) {
      let d = String(v || '').replace(/\D/g, '')
      if (d.indexOf('55') === 0 && d.length >= 12) d = d.slice(2)
      if (d.length === 10) {
        const p = d.charAt(2)
        if (p === '6' || p === '7' || p === '8' || p === '9')
          return d.slice(0, 2) + '9' + d.slice(2)
      }
      return d
    }

    // ---------- 1) garante o 55 no phone_digits ----------
    const todos = app.findRecordsByFilter('contacts', 'phone_digits != ""', 'created', 5000, 0)
    let normalizados = 0
    for (let i = 0; i < todos.length; i++) {
      const c = todos[i]
      let d = String(c.getString('phone_digits') || '').replace(/\D/g, '')
      if (d.length === 10 || d.length === 11) {
        c.set('phone_digits', '55' + d)
        app.save(c)
        normalizados++
      }
    }

    // ---------- 2) dedup pelo número canônico ----------
    const relidos = app.findRecordsByFilter('contacts', 'phone_digits != ""', 'created', 5000, 0)
    const grupos = {}
    for (let i = 0; i < relidos.length; i++) {
      const r = relidos[i]
      const k = canon(r.getString('phone_digits'))
      if (!k) continue
      if (!grupos[k]) grupos[k] = []
      grupos[k].push(r)
    }

    let marcados = 0
    const chaves = Object.keys(grupos)
    for (let i = 0; i < chaves.length; i++) {
      const lista = grupos[chaves[i]]
      if (lista.length < 2) continue
      // fica o primeiro ativo como principal (lista ordenada por created)
      const principal = lista[0]
      for (let j = 1; j < lista.length; j++) {
        const outro = lista[j]
        if (outro.id === principal.id) continue
        if (outro.getBool('recompra_paused')) continue
        const notas = outro.getString('notes') || ''
        const marca =
          '[mesmo telefone de ' + principal.id + ' (' + principal.getString('name') + ')]'
        if (notas.indexOf(marca) < 0) {
          outro.set('notes', (notas + (notas ? '\n' : '') + marca).slice(0, 4000))
        }
        outro.set('recompra_paused', true)
        outro.set('recompra_next_at', '')
        app.save(outro)
        marcados++
      }
    }

    app
      .logger()
      .info('fecho dedup', 'normalizados', String(normalizados), 'marcados', String(marcados))
  },
  (app) => {},
)
