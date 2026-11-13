// 0013 — pedido de revenda: dados da empresa no cadastro e no usuário.
// O cliente do app pede acesso de revenda informando CNPJ/CPF, empresa e cidade.
// A equipe aprova no CRM; só então o preço de atacado passa a valer.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    ;[
      { name: 'company', max: 120 },
      { name: 'doc', max: 30 },
      { name: 'city', max: 80 },
      { name: 'phone', max: 30 },
      { name: 'tier_note', max: 500 },
    ].forEach((f) => {
      if (!users.fields.getByName(f.name)) {
        users.fields.add(new TextField({ name: f.name, max: f.max }))
      }
    })
    if (!users.fields.getByName('tier_requested_at')) {
      users.fields.add(new DateField({ name: 'tier_requested_at' }))
    }
    // o próprio usuário pode pedir (tier_requested_at), mas nunca aprovar
    users.updateRule =
      '(@request.auth.id = id && @request.body.role:changed = false && @request.body.tier:changed = false && @request.body.tier_approved:changed = false) || @request.auth.role = "admin"'
    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    ;['company', 'doc', 'city', 'phone', 'tier_note', 'tier_requested_at'].forEach((n) => {
      try {
        users.fields.removeByName(n)
      } catch (_) {}
    })
    app.save(users)
  },
)
