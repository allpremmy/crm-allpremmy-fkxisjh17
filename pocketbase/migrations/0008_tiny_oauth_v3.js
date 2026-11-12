// Tiny API v3 (OAuth 2.0) — guarda os tokens e o estado da conexão.
// A v3 usa access_token de ~4 h e refresh_token curto; guardamos os dois
// para renovar automaticamente sem pedir login de novo.
migrate(
  (app) => {
    const auth = new Collection({
      name: 'tiny_auth',
      type: 'base',
      listRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      viewRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'access_token', type: 'text', max: 4000 },
        { name: 'refresh_token', type: 'text', max: 4000 },
        { name: 'expires_at', type: 'date' },
        { name: 'connected_at', type: 'date' },
        { name: 'last_refresh_at', type: 'date' },
        { name: 'account', type: 'text', max: 200 },
        { name: 'last_error', type: 'text', max: 500 },
        { name: 'mode', type: 'select', maxSelect: 1, values: ['v2', 'v3'] },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
    })
    app.save(auth)

    // marca a versão da API usada na última sincronização de cada produto
    const products = app.findCollectionByNameOrId('products')
    if (!products.fields.getByName('tiny_api')) {
      products.fields.add(new SelectField({ name: 'tiny_api', maxSelect: 1, values: ['v2', 'v3'] }))
    }
    if (!products.fields.getByName('tiny_available')) {
      products.fields.add(new NumberField({ name: 'tiny_available', min: 0 }))
    }
    app.save(products)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('tiny_auth'))
    } catch (_) {}
    const products = app.findCollectionByNameOrId('products')
    ;['tiny_api', 'tiny_available'].forEach((n) => {
      try {
        products.fields.removeByName(n)
      } catch (_) {}
    })
    app.save(products)
  },
)
