// Perfis de acesso: admin (vê tudo) e vendedor (vê apenas os próprios registros e metas)
migrate(
  (app) => {
    const AUTH = "@request.auth.id != ''"
    const ADMIN = '@request.auth.role = "admin"'

    // ---------- users: campo role ----------
    const users = app.findCollectionByNameOrId('users')
    if (!users.fields.getByName('role')) {
      users.fields.add(
        new SelectField({ name: 'role', values: ['admin', 'vendedor'], maxSelect: 1 }),
      )
    }
    users.listRule = `${AUTH} && (id = @request.auth.id || ${ADMIN})`
    users.viewRule = `${AUTH} && (id = @request.auth.id || ${ADMIN})`
    // cadastro livre só cria vendedor; admin cria qualquer perfil
    users.createRule = `(@request.auth.id = '' && @request.body.role = "vendedor") || ${ADMIN}`
    // ninguém muda o próprio perfil; admin muda o de qualquer um
    users.updateRule = `(@request.auth.id = id && @request.body.role:changed = false) || ${ADMIN}`
    users.deleteRule = `${AUTH} && ${ADMIN}`
    app.save(users)

    // quem já existe vira administrador
    app.db().newQuery("UPDATE users SET role = 'admin' WHERE role IS NULL OR role = ''").execute()

    // ---------- order_items ganha dono (herdado do pedido) ----------
    const items = app.findCollectionByNameOrId('order_items')
    if (!items.fields.getByName('owner')) {
      items.fields.add(
        new RelationField({
          name: 'owner',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
        }),
      )
    }
    app.save(items)
    app
      .db()
      .newQuery(
        'UPDATE order_items SET owner = (SELECT owner FROM orders WHERE orders.id = order_items."order") WHERE owner = \'\' OR owner IS NULL',
      )
      .execute()

    const owner = (col) => {
      col.listRule = `${AUTH} && (${ADMIN} || owner = @request.auth.id)`
      col.viewRule = `${AUTH} && (${ADMIN} || owner = @request.auth.id)`
      col.createRule = `${AUTH} && (${ADMIN} || owner = @request.auth.id)`
      col.updateRule = `${AUTH} && (${ADMIN} || owner = @request.auth.id)`
      col.deleteRule = `${AUTH} && (${ADMIN} || owner = @request.auth.id)`
      app.save(col)
    }

    // vendedor enxerga só os próprios registros
    ;['contacts', 'deals', 'orders', 'activities', 'after_sales', 'goals', 'order_items'].forEach(
      (name) => {
        owner(app.findCollectionByNameOrId(name))
      },
    )

    // catálogo é compartilhado: todos leem, só admin altera
    const products = app.findCollectionByNameOrId('products')
    products.listRule = AUTH
    products.viewRule = AUTH
    products.createRule = `${AUTH} && ${ADMIN}`
    products.updateRule = `${AUTH} && ${ADMIN}`
    products.deleteRule = `${AUTH} && ${ADMIN}`
    app.save(products)
  },
  (app) => {
    const AUTH = "@request.auth.id != ''"
    const users = app.findCollectionByNameOrId('users')
    users.listRule = 'id = @request.auth.id'
    users.viewRule = 'id = @request.auth.id'
    users.createRule = ''
    users.updateRule = 'id = @request.auth.id'
    users.deleteRule = 'id = @request.auth.id'
    try {
      users.fields.removeByName('role')
    } catch (_) {}
    app.save(users)

    ;['contacts', 'deals', 'orders', 'activities', 'after_sales', 'goals', 'order_items'].forEach(
      (name) => {
        const col = app.findCollectionByNameOrId(name)
        col.listRule = AUTH
        col.viewRule = AUTH
        col.createRule = AUTH
        col.updateRule = AUTH
        col.deleteRule = AUTH
        app.save(col)
      },
    )
  },
)
