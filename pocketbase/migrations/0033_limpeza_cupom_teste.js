// 0033 — limpeza do cupom de teste (15/11/2026).
//
// Emiti um cupom real para a Mariana Magalhães para validar o fluxo:
// REC3K57G2, 10% com teto de R$ 30. Testei os três cenários de valor e o
// teto funcionou. O cupom é FALSO e não pode ficar ativo — se alguém usasse,
// daria desconto a um cliente que nunca recebeu a mensagem.
migrate(
  (app) => {
    let removidos = 0
    let cupons = []
    try {
      cupons = app.findRecordsByFilter('cupons', '', '-created', 5000, 0)
    } catch (_) {
      cupons = []
    }
    for (let i = 0; i < cupons.length; i++) {
      const c = cupons[i]
      if (c.getString('codigo') !== 'REC3K57G2') continue
      try {
        app.delete(c)
        removidos++
      } catch (_) {}
    }
    try {
      app.logger().info('limpeza cupom teste', 'removidos', String(removidos))
    } catch (_) {}
  },
  (app) => {
    // sem volta: dado de teste
  },
)
