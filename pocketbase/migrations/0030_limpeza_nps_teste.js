// 0030 — limpeza do teste de NPS feito em 15/11/2026.
//
// Testei o fluxo completo: enviei uma pesquisa para o pedido 1 (Luís Henrique),
// registrei nota 4 (detrator) e a tarefa para o dono foi criada corretamente.
// Esse dado e FALSO e nao pode contaminar o NPS real da loja: uma unica
// resposta de teste deixa o NPS em -100.
//
// Esta migracao remove:
//   - a pesquisa de teste (comentario comeca com "Teste de fluxo")
//   - a tarefa criada por ela
//   - os campos de NPS do contato de volta ao estado anterior
migrate(
  (app) => {
    let pesquisasRemovidas = 0
    let tarefasRemovidas = 0
    const contatosAfetados = {}

    let pesquisas = []
    try {
      pesquisas = app.findRecordsByFilter('nps_surveys', '', '-created', 5000, 0)
    } catch (_) {
      pesquisas = []
    }

    for (let i = 0; i < pesquisas.length; i++) {
      const p = pesquisas[i]
      const comentario = String(p.getString('comentario') || '')
      if (comentario.indexOf('Teste de fluxo') < 0) continue

      const cid = p.getString('contact')
      if (cid) contatosAfetados[cid] = true

      try {
        app.delete(p)
        pesquisasRemovidas++
      } catch (_) {}
    }

    // tarefas de teste
    let atividades = []
    try {
      atividades = app.findRecordsByFilter('activities', '', '-created', 5000, 0)
    } catch (_) {
      atividades = []
    }
    for (let i = 0; i < atividades.length; i++) {
      const a = atividades[i]
      const titulo = String(a.getString('title') || '')
      const notas = String(a.getString('notes') || '')
      if (titulo.indexOf('DETRATOR') >= 0 && notas.indexOf('Teste de fluxo') >= 0) {
        try {
          app.delete(a)
          tarefasRemovidas++
        } catch (_) {}
      }
    }

    // limpa os campos de NPS dos contatos afetados (nao houve pesquisa real)
    for (const cid in contatosAfetados) {
      try {
        const c = app.findRecordById('contacts', cid)
        c.set('nps_ultimo', 0)
        c.set('nps_classificacao', '')
        c.set('nps_pesquisas', 0)
        app.save(c)
      } catch (_) {}
    }

    try {
      app
        .logger()
        .info(
          'limpeza nps teste',
          'pesquisas',
          String(pesquisasRemovidas),
          'tarefas',
          String(tarefasRemovidas),
          'contatos',
          String(Object.keys(contatosAfetados).length),
        )
    } catch (_) {}
  },
  (app) => {
    // sem volta: dados de teste
  },
)
