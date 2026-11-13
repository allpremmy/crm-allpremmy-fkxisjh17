// 0015 — corrige a regra de cadastro público: tier ausente é aceito.
// A versão anterior exigia `@request.body.tier` presente, então um cadastro
// sem esse campo (o normal) era recusado com 400.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.createRule =
      '(@request.auth.id = "" && (@request.body.role = "vendedor" || @request.body.role:isset = false) && (@request.body.tier:isset = false || @request.body.tier = "" || @request.body.tier = "varejo") && (@request.body.tier_approved:isset = false || @request.body.tier_approved = false)) || @request.auth.role = "admin"'
    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.createRule =
      '(@request.auth.id = "" && @request.body.role = "vendedor") || @request.auth.role = "admin"'
    app.save(users)
  },
)
