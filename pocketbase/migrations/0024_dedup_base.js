// 0024 — deduplicação da base (pedido do dono, 14/11/2026).
// Dois tipos de duplicata encontrados na base real:
//
// 1) CELULAR ANTIGO SEM O NONO DÍGITO (43 casos): a agenda tem o mesmo
//    telefone em duas grafias — 55+DDD+8 dígitos (formato pré-2016) e
//    55+DDD+9+8 dígitos (formato atual). Ex.: "Adriana Cunhada" e "Adriana"
//    eram a mesma pessoa. A regra: se existe o par com 9, o registro SEM o 9
//    é o antigo e é absorvido — fica o de nome mais completo, e o telefone
//    antigo vai para notes, para não perder o histórico.
//
// 2) MESMO TELEFONE EM DOIS CADASTROS (2 casos): Girlene (atacado + app) e
//    um número com dois nomes diferentes. Fica o mais antigo como principal e
//    o outro é marcado, sem apagar nada (nada se perde).
//
// Nada é apagado. Registro absorvido vira recompra_paused e recebe nota,
// porque pode ter histórico de compra ligado a ele.
migrate(
  (app) => {
    const todos = app.findRecordsByFilter('contacts', 'phone_digits != ""', 'created', 5000, 0)
    const porNumero = {}
    for (let i = 0; i < todos.length; i++) {
      const d = String(todos[i].getString('phone_digits') || '').replace(/\D/g, '')
      if (!d) continue
      if (!porNumero[d]) porNumero[d] = []
      porNumero[d].push(todos[i])
    }

    const nota = function (rec, texto) {
      const atual = rec.getString('notes') || ''
      if (atual.indexOf(texto) >= 0) return
      rec.set('notes', (atual + (atual ? '\n' : '') + texto).slice(0, 4000))
    }

    // ---------- 1) celular sem o nono dígito ----------
    let absorvidos = 0
    const chaves = Object.keys(porNumero)
    for (let i = 0; i < chaves.length; i++) {
      const d = chaves[i]
      if (d.length !== 12 || d.slice(0, 2) !== '55') continue
      const com9 = '55' + d.slice(2, 4) + '9' + d.slice(4)
      const novos = porNumero[com9]
      if (!novos || !novos.length) continue

      const antigos = porNumero[d]
      const atual = novos[0]
      for (let j = 0; j < antigos.length; j++) {
        const velho = antigos[j]
        if (velho.id === atual.id) continue

        // mantém o nome mais completo no registro atual
        if (String(velho.getString('name')).length > String(atual.getString('name')).length) {
          atual.set('name', velho.getString('name'))
        }
        // preserva o que o antigo tinha e o novo não
        if (!atual.getString('email') && velho.getString('email'))
          atual.set('email', velho.getString('email'))
        if (!atual.getString('doc') && velho.getString('doc'))
          atual.set('doc', velho.getString('doc'))
        if (!atual.getString('company') && velho.getString('company'))
          atual.set('company', velho.getString('company'))
        if (!atual.getString('last_purchase_at') && velho.getString('last_purchase_at'))
          atual.set('last_purchase_at', velho.getString('last_purchase_at'))
        if (velho.getString('kind') === 'loja_revenda') atual.set('kind', 'loja_revenda')
        app.save(atual)

        nota(velho, '[duplicado de ' + atual.id + ' — telefone antigo sem o 9: ' + d + ']')
        velho.set('recompra_paused', true)
        velho.set('recompra_next_at', '')
        app.save(velho)
        absorvidos++
      }
    }

    // ---------- 2) mesmo telefone em cadastros diferentes ----------
    let marcados = 0
    const multi = {}
    const relidos = app.findRecordsByFilter('contacts', 'phone_digits != ""', 'created', 5000, 0)
    for (let i = 0; i < relidos.length; i++) {
      const d = String(relidos[i].getString('phone_digits') || '').replace(/\D/g, '')
      if (!multi[d]) multi[d] = []
      multi[d].push(relidos[i])
    }
    const chaves2 = Object.keys(multi)
    for (let i = 0; i < chaves2.length; i++) {
      const lista = multi[chaves2[i]]
      if (lista.length < 2) continue
      // fica o mais antigo (lista já vem ordenada por created)
      const principal = lista[0]
      for (let j = 1; j < lista.length; j++) {
        const outro = lista[j]
        nota(
          outro,
          '[mesmo telefone de ' + principal.id + ' (' + principal.getString('name') + ')]',
        )
        if (!outro.getBool('recompra_paused')) {
          outro.set('recompra_paused', true)
          outro.set('recompra_next_at', '')
          marcados++
        }
        app.save(outro)
      }
    }

    app
      .logger()
      .info('dedup base', 'sem_nono_digito', String(absorvidos), 'mesmo_telefone', String(marcados))
  },
  (app) => {},
)
