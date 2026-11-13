// 0011 — prepara catálogo, usuários e pedidos para a API do app.
// - products.image_url: foto real vinda do Tiny (anexos do produto).
// - users.tier / tier_approved / tier_approved_at: revendedor aprovado pelo
//   admin vê 35% de desconto. A regra de update impede o próprio usuário de se
//   promover e ganhar o desconto sozinho.
// - canal/source "app" nas opções existentes.
migrate(
  (app) => {
    const products = app.findCollectionByNameOrId('products')
    if (!products.fields.getByName('image_url')) {
      products.fields.add(new TextField({ name: 'image_url', max: 500 }))
    }
    app.save(products)

    const users = app.findCollectionByNameOrId('users')
    if (!users.fields.getByName('tier')) {
      users.fields.add(
        new SelectField({ name: 'tier', values: ['varejo', 'revendedor'], maxSelect: 1 }),
      )
    }
    if (!users.fields.getByName('tier_approved')) {
      users.fields.add(new BoolField({ name: 'tier_approved' }))
    }
    if (!users.fields.getByName('tier_approved_at')) {
      users.fields.add(new DateField({ name: 'tier_approved_at' }))
    }
    users.updateRule =
      '(@request.auth.id = id && @request.body.role:changed = false && @request.body.tier:changed = false && @request.body.tier_approved:changed = false) || @request.auth.role = "admin"'
    app.save(users)

    const orders = app.findCollectionByNameOrId('orders')
    const orderChannel = orders.fields.getByName('channel')
    if (orderChannel && orderChannel.values.indexOf('app') < 0) {
      orderChannel.values = orderChannel.values.concat(['app'])
      app.save(orders)
    }

    const deals = app.findCollectionByNameOrId('deals')
    const dealChannel = deals.fields.getByName('channel')
    if (dealChannel && dealChannel.values.indexOf('app') < 0) {
      dealChannel.values = dealChannel.values.concat(['app'])
      app.save(deals)
    }

    const contacts = app.findCollectionByNameOrId('contacts')
    const source = contacts.fields.getByName('source')
    if (source && source.values.indexOf('app') < 0) {
      source.values = source.values.concat(['app'])
      app.save(contacts)
    }
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.fields.removeByName('tier_approved_at')
    users.fields.removeByName('tier_approved')
    users.fields.removeByName('tier')
    users.updateRule =
      '(@request.auth.id = id && @request.body.role:changed = false) || @request.auth.role = "admin"'
    app.save(users)

    const products = app.findCollectionByNameOrId('products')
    products.fields.removeByName('image_url')
    app.save(products)
  },
)
