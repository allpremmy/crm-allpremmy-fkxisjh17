// 0014 — fecha o furo de privilégio do cadastro público.
// A regra de criação aceitava o corpo inteiro: qualquer visitante podia enviar
// tier="revendedor" + tier_approved=true no cadastro e ganhar 35% de desconto.
// Agora o cadastro público só pode criar o que for varejo ou nulo; o resto é
// promovido pela equipe no CRM (que está autenticada como admin).
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.createRule =
      '(@request.auth.id = "" && @request.body.role = "vendedor" && (@request.body.tier = "varejo" || @request.body.tier = "" || @request.body.tier = null) && @request.body.tier_approved:isset = false) || @request.auth.role = "admin"'
    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.createRule =
      '(@request.auth.id = "" && @request.body.role = "vendedor") || @request.auth.role = "admin"'
    app.save(users)
  },
)
