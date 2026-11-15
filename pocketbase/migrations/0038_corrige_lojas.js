// 0038 — corrige os dados das lojas e restringe a retirada.
//
// TRES PROBLEMAS QUE ESTA MIGRACAO RESOLVE:
//
// 1) CEP ERRADO nas duas lojas. O app tinha 61619-000 (Nova Metropole) e
//    61645-000 (Jurema). Os CEPs reais, medidos no Google Maps:
//    61658-730 e 61652-140. CEP errado afeta frete e cadastro.
//
// 2) COORDENADA ERRADA em 4 a 5 km. O app tinha lat -3,7327 (Nova Metropole)
//    e -3,7289 (Jurema). As reais: -3,7709914 e -3,7741081. Com a coordenada
//    errada, "tracar rota" no app leva o cliente para outro lugar.
//
// 3) RETIRADA SO NA NOVA METROPOLE. Decisao do dono em 15/11/2026: a retirada
//    fica disponivel apenas na loja da Nova Metropole. O Jurema continua
//    ativo como loja, mas com retirada = false (nao recebe pedido do app).
//
// Nada e apagado: as duas lojas continuam cadastradas.
migrate(
  (app) => {
    const dados = [
      {
        nome: 'nova',
        match: 'metr',
        cep: '61658-730',
        latitude: -3.7709914,
        longitude: -38.6557418,
        retirada: true,
        observacao: 'Loja matriz. Aceita retirada de pedido do app. Domingo fechado.',
      },
      {
        nome: 'jurema',
        match: 'jurema',
        cep: '61652-140',
        latitude: -3.7741081,
        longitude: -38.6280685,
        retirada: false,
        observacao:
          'Dentro do Shopping Jurema. NAO aceita retirada de pedido do app (decisao do dono, 15/11). Domingo fechado.',
      },
    ]

    let atualizados = 0
    let lojas = []
    try {
      lojas = app.findRecordsByFilter('store_units', '', 'nome', 100, 0)
    } catch (_) {
      lojas = []
    }

    for (let i = 0; i < lojas.length; i++) {
      const loja = lojas[i]
      const nome = String(loja.getString('nome') || '').toLowerCase()
      const bairro = String(loja.getString('bairro') || '').toLowerCase()
      const alvo = nome + ' ' + bairro

      for (let j = 0; j < dados.length; j++) {
        const d = dados[j]
        if (alvo.indexOf(d.match) < 0) continue
        try {
          loja.set('cep', d.cep)
          loja.set('latitude', d.latitude)
          loja.set('longitude', d.longitude)
          loja.set('retirada', d.retirada)
          loja.set('observacao', d.observacao)
          loja.set('horario', 'Seg a sab, 9h as 12h e 15h as 20h')
          app.save(loja)
          atualizados++
        } catch (err) {
          app.logger().warn('0038 loja ' + d.nome, 'err', String(err).slice(0, 150))
        }
        break
      }
    }

    try {
      app.logger().info('0038 lojas corrigidas', 'qtd', String(atualizados))
    } catch (_) {}
  },
  (app) => {
    // sem volta: correcao de dado real
  },
)
