// Horário oficial das lojas (regra do dono, 15/11/2026):
// seg–sáb 9h–12h e 15h–20h nas DUAS lojas; domingo fechado.
// Antes a matriz dizia "9h às 18h" (sem fechar para o almoço) e o Jurema dizia
// "horário do Shopping Jurema", que o cliente não consegue interpretar.
// É o horário que o app mostra no checkout de retirada e na tela de lojas —
// horário errado no app vira cliente na porta fechada.
migrate(
  (app) => {
    const HORARIO = 'Seg a sáb, 9h às 12h e 15h às 20h'
    const lojas = app.findRecordsByFilter('store_units', 'id != ""', 'ordem', 50, 0)
    for (let i = 0; i < lojas.length; i++) {
      const l = lojas[i]
      l.set('horario', HORARIO)
      // o aviso de portão precisa sair do campo: "observacao" é o que aparece
      // debaixo do endereço no app
      const nome = String(l.getString('nome') || '')
      if (nome.indexOf('Jurema') >= 0) {
        l.set('observacao', 'Dentro do Shopping Jurema. Domingo fechado.')
      } else {
        l.set('observacao', 'Loja matriz. Domingo fechado.')
      }
      app.save(l)
    }
  },
  (app) => {
    // volta ao texto anterior (não há dado melhor para restaurar)
    const lojas = app.findRecordsByFilter('store_units', 'id != ""', 'ordem', 50, 0)
    for (let i = 0; i < lojas.length; i++) {
      const l = lojas[i]
      l.set('horario', 'Seg a sáb, 9h às 18h')
      app.save(l)
    }
  },
)
