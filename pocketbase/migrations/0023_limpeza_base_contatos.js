// 0023 — saneamento da base importada da agenda do telefone (14/11/2026).
// A rota de importação gravou phone_digits sem o "55" quando o número veio
// com 10-11 dígitos, o que quebra o casamento com o WhatsApp e com o app
// (que usa telefone com 55). Aqui normaliza tudo e separa empresa de pessoa.
migrate(
  (app) => {
    const lista = app.findRecordsByFilter('contacts', 'phone_digits != ""', 'created', 5000, 0)
    let normalizados = 0
    let empresas = 0

    const palavrasEmpresa = [
      'transportadora',
      'turismo',
      'transportes',
      'modas',
      'comercio',
      'comércio',
      'ltda',
      'eireli',
      'fornecedor',
      'atacado',
      'distribuidora',
      'fashion',
      'store',
      'shop',
      'varejo',
      'roupas',
      'boutique',
      'comercial',
      'industria',
      'indústria',
      'textil',
      'têxtil',
      'correio',
      'mercantil',
      'bazar',
      'presentes',
      'mega shop',
    ]

    for (let i = 0; i < lista.length; i++) {
      const c = lista[i]
      let d = String(c.getString('phone_digits') || '').replace(/\D/g, '')
      let mudou = false

      if (d.length === 10 || d.length === 11) {
        d = '55' + d
        c.set('phone_digits', d)
        mudou = true
        normalizados++
      }

      const nome = String(c.getString('name') || '')
      const baixo = nome.toLowerCase()
      let ehEmpresa = false
      for (let j = 0; j < palavrasEmpresa.length; j++) {
        if (baixo.indexOf(palavrasEmpresa[j]) >= 0) {
          ehEmpresa = true
          break
        }
      }
      if (ehEmpresa && c.getString('kind') !== 'loja_revenda') {
        c.set('kind', 'loja_revenda')
        c.set('tipo', 'cliente')
        mudou = true
        empresas++
      }

      if (mudou) app.save(c)
    }
    app
      .logger()
      .info('saneamento base', 'normalizados', String(normalizados), 'empresas', String(empresas))
  },
  (app) => {},
)
