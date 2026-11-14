// 0027 — limpeza dos contatos de teste que eu criei em 14/11/2026.
//
// Criei 3 contatos de teste ("Teste Import Um/Dois/Sem 55") para provar que o
// import por WhatsApp funciona e que roda duas vezes sem duplicar. Eles nao
// sao clientes reais. Esta migracao remove apenas esses.
migrate(
  (app) => {
    const nomes = ['Teste Import Um', 'Teste Import Dois', 'Teste Import Tres', 'Teste Sem 55']
    let removidos = 0
    let todos = []
    try {
      todos = app.findRecordsByFilter('contacts', '', '', 5000, 0)
    } catch (_) {
      todos = []
    }
    for (let i = 0; i < todos.length; i++) {
      const c = todos[i]
      const nome = String(c.getString('name') || '')
      if (nomes.indexOf(nome) < 0) continue
      // so remove se realmente for de teste (source whatsapp e sem tiny_id)
      if (c.getString('tiny_id')) continue
      try {
        app.delete(c)
        removidos++
      } catch (_) {}
    }
    try {
      app.logger().info('limpeza contatos de teste', 'removidos', String(removidos))
    } catch (_) {}
  },
  (app) => {
    // sem volta: dados de teste
  },
)
