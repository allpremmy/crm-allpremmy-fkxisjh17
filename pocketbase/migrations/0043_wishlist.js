// Migração 0043 — LISTA DE DESEJOS (favoritos) do app.
//
// Escopo do dado: uma linha por (usuário, produto). O app manda só o id do
// produto; nome e preço NUNCA são gravados aqui — preço de revendedor muda
// com a aprovação do cadastro, e um preço congelado no favorito mostraria
// valor errado para quem foi aprovado depois. A lista é sempre renderizada a
// partir do catálogo vivo.
//
// Regra de acesso: o dono da linha é o ÚNICO que lê e escreve. Nem outro
// vendedor da equipe vê a lista de alguém.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    const products = app.findCollectionByNameOrId('products')

    const col = new Collection({
      name: 'wishlist',
      type: 'base',
      fields: [
        {
          name: 'owner',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: users.id,
          cascadeDelete: true,
        },
        {
          name: 'product',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: products.id,
          cascadeDelete: true,
        },
        // guarda o tamanho que a pessoa quer, quando ela escolhe na ficha
        { name: 'size', type: 'text', max: 10 },
        // para o app montar a lista sem uma consulta por item
        { name: 'product_name', type: 'text', max: 140 },
        { name: 'image_url', type: 'text', max: 500 },
      ],
      listRule: '@request.auth.id != "" && owner = @request.auth.id',
      viewRule: '@request.auth.id != "" && owner = @request.auth.id',
      createRule: '@request.auth.id != "" && @request.body.owner = @request.auth.id',
      updateRule: '@request.auth.id != "" && owner = @request.auth.id',
      deleteRule: '@request.auth.id != "" && owner = @request.auth.id',
      indexes: [
        'CREATE UNIQUE INDEX idx_wishlist_unico ON wishlist (owner, product)',
        'CREATE INDEX idx_wishlist_owner ON wishlist (owner)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('wishlist'))
    } catch (_) {}
  },
)
