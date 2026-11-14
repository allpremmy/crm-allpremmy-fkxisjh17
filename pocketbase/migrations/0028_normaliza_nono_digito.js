// 0028 — normaliza o nono digito dos celulares brasileiros.
//
// AUTORIZADO pelo dono em 14/11/2026: "pode inserir o digito 9 que vai funcionar".
//
// PROBLEMA: o import do WhatsApp trouxe 3.531 contatos e parte deles veio com
// telefone de 8 digitos (ex.: +55 (85) 9867-4094). Mensagem para numero sem o
// nono digito NAO ENTREGA — e a campanha falha em silencio, sem erro.
//
// REGRA APLICADA (a correta, nao a apressada):
//   telefone brasileiro tem 10 ou 11 digitos com DDD:
//     FIXO    = DDD + 8 digitos, comecando por 2, 3, 4 ou 5
//     CELULAR = DDD + 9 digitos, comecando por 9 (ou 6,7,8 nos numeros antigos)
//   Portanto, para numeros com DDD + 8 digitos:
//     - comeca com 6,7,8,9 -> e celular antigo, INSERE o 9 na frente
//     - comeca com 2,3,4,5 -> e telefone FIXO, NAO MEXE
//
// Inserir 9 em fixo criaria numero inexistente. Por isso a regra e por faixa.
migrate(
  (app) => {
    let corrigidos = 0
    let fixosPreservados = 0
    let jaOk = 0
    let suspeitos = 0

    let contatos = []
    try {
      contatos = app.findRecordsByFilter('contacts', '', '', 10000, 0)
    } catch (_) {
      contatos = []
    }

    for (let i = 0; i < contatos.length; i++) {
      const c = contatos[i]
      const bruto = c.getString('phone') || c.getString('celular') || ''
      if (!bruto) continue

      const dig = String(bruto).replace(/\D/g, '')
      if (!dig) continue

      // precisa ter DDD + 8 digitos = 10 digitos, ou ja com 55 = 12
      let nacional = dig
      if (nacional.length === 12 && nacional.slice(0, 2) === '55') nacional = nacional.slice(2)
      else if (nacional.length === 13 && nacional.slice(0, 2) === '55') {
        // ja tem 9 digitos no numero (DDD + 9 = 11, +55 = 13)
        jaOk++
        continue
      }

      if (nacional.length === 11) {
        jaOk++
        continue
      }

      if (nacional.length !== 10) {
        suspeitos++
        continue
      }

      const ddd = nacional.slice(0, 2)
      const primeiro = nacional.charAt(2)

      // fixo: 2,3,4,5 -> preserva
      if (primeiro === '2' || primeiro === '3' || primeiro === '4' || primeiro === '5') {
        fixosPreservados++
        continue
      }

      // celular antigo: 6,7,8,9 -> insere o 9
      if (primeiro === '6' || primeiro === '7' || primeiro === '8' || primeiro === '9') {
        const novo = ddd + '9' + nacional.slice(2)
        const completo = '+55 (' + ddd + ') ' + novo.slice(2, 7) + '-' + novo.slice(7)
        try {
          c.set('phone', completo)
          c.set('celular', completo)
          c.set('phone_digits', '55' + novo)
          app.save(c)
          corrigidos++
        } catch (_) {}
        continue
      }

      suspeitos++
    }

    try {
      app
        .logger()
        .info(
          'nono digito',
          'corrigidos',
          String(corrigidos),
          'fixos_preservados',
          String(fixosPreservados),
          'ja_ok',
          String(jaOk),
          'suspeitos',
          String(suspeitos),
        )
    } catch (_) {}
  },
  (app) => {
    // sem volta: correcao de dado
  },
)
