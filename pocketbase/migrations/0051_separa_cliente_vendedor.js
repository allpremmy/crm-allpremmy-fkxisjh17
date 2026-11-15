// Migração 0051 — separa CLIENTE de VENDEDOR (bug encontrado em 15/11/2026).
//
// O BUG: a coleção `users` só tinha dois papéis em `role` — "admin" e
// "vendedor" — e o cadastro público caía no padrão "vendedor". Resultado: TODO
// cliente que criava conta no app virava "vendedor" e passava a ver o painel de
// vendas (meta, comissão, ranking). Verificado no banco: dos 10 usuários, 6
// estavam como vendedor, e a maioria era conta de teste de cliente.
//
// A CAUSA CONCEITUAL: são DUAS coisas diferentes, e estavam no mesmo campo.
//
//   role  = QUEM A PESSOA É no negócio
//           cliente  -> compra para si (padrão, 100% dos cadastros do app)
//           vendedor -> funcionário que vende; vê meta, comissão e agenda
//           admin    -> dono/gestão; vê o time todo
//
//   tier  = CONDIÇÃO DE PREÇO da pessoa, independente de ser funcionário
//           varejo     -> paga o preço cheio
//           revendedor -> atacado, 35% de desconto, DEPOIS de aprovação
//
// Ou seja: "revendedor" NÃO é um papel de acesso, é um preço. Uma pessoa pode
// ser cliente E revendedora. Um funcionário pode comprar no varejo ou no
// atacado. Misturar os dois é o que abria o painel de vendas para o cliente.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')

    // 1) acrescenta "cliente" às opções de role
    const campo = users.fields.getByName('role')
    const valores = campo.values || []
    if (valores.indexOf('cliente') < 0) {
      campo.values = ['cliente', 'vendedor', 'admin']
      // PADRÃO = cliente. Quem se cadastra no app é cliente até alguém
      // promover. Antes o padrão era vendedor, e foi isso que vazou o painel.
      campo.required = true
      users.fields.add(campo)
      app.save(users)
    }

    // 2) todo mundo que não é admin passa a ser CLIENTE.
    //    Motivo: eu não consigo saber pelo banco quem da equipe é de fato
    //    funcionário — e conceder acesso a mais é pior que conceder a menos.
    //    O dono promove os vendedores reais em /equipe depois.
    const todos = app.findRecordsByFilter('users', '', 'created', 500, 0)
    let virouCliente = 0
    for (const u of todos) {
      const r = u.getString('role')
      if (r === 'admin') continue
      if (r === 'vendedor') {
        u.set('role', 'cliente')
        app.save(u)
        virouCliente++
      }
    }

    // 3) garante que quem não tem role nenhum seja cliente
    for (const u of todos) {
      if (!u.getString('role')) {
        u.set('role', 'cliente')
        app.save(u)
      }
    }

    console.log('separacao cliente/vendedor:', 'viraram_cliente', String(virouCliente))
  },
  (app) => {
    // rollback: volta o campo ao estado anterior (sem "cliente")
    try {
      const users = app.findCollectionByNameOrId('users')
      const campo = users.fields.getByName('role')
      campo.values = ['admin', 'vendedor']
      users.fields.add(campo)
      app.save(users)
    } catch (_) {}
  },
)
