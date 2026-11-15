// 0031 — trata o contato "Consumidor Final" como contato de SISTEMA.
//
// DECISAO DO DONO (15/11/2026): os 198 pedidos de "Consumidor Final" sao
// vendas que o Tiny lancou sem identificar o cliente.
//
// PROBLEMA QUE ISSO CAUSA: o relatorio de recompra tratava esse contato como
// se fosse UMA pessoa que comprou 198 vezes (R$ 40.593,75) — o que infla a
// taxa de recompra e o gasto medio, e esconde o fato real: so 5 pessoas
// fisicas recompraram.
//
// O QUE ESTA MIGRACAO FAZ:
//   - marca o contato com tipo = 'sistema' (campo ja existe, valor ja existe)
//   - NAO apaga nada: os pedidos continuam no CRM, porque somam faturamento
//   - a partir daqui os relatorios de COMPORTAMENTO (recompra, RFM, campanha,
//     agenda) ignoram quem e 'sistema'; os de FATURAMENTO continuam contando
//
// Os 894 encalhados: o dono decidiu DEIXAR para o novo estoque. Nada a fazer.
migrate(
  (app) => {
    let marcados = 0
    const padroes = [
      'consumidor final',
      'consumidor',
      'cliente nao identificado',
      'cliente não identificado',
      'sem cliente',
      'nao informado',
      'não informado',
      'balcao',
      'balcão',
      'diversos',
    ]

    let contatos = []
    try {
      contatos = app.findRecordsByFilter('contacts', '', '', 20000, 0)
    } catch (_) {
      contatos = []
    }

    for (let i = 0; i < contatos.length; i++) {
      const c = contatos[i]
      const nome = String(c.getString('name') || '')
        .trim()
        .toLowerCase()
      if (!nome) continue

      let ehSistema = false
      for (let j = 0; j < padroes.length; j++) {
        if (nome === padroes[j]) {
          ehSistema = true
          break
        }
      }
      if (!ehSistema) continue

      try {
        c.set('tipo', 'sistema')
        app.save(c)
        marcados++
      } catch (_) {}
    }

    try {
      app.logger().info('consumidor final como sistema', 'marcados', String(marcados))
    } catch (_) {}
  },
  (app) => {
    // sem volta: correcao de classificacao
  },
)
