// 0016 — guarda os arquivos de marca (logo, ícone) no backend.
// Ficam numa coleção simples com leitura pública, servidos por /backend/v1/app/logo.
migrate(
  (app) => {
    const existing = app.findCollections().filter((c) => c.name === 'site_assets')
    if (existing.length) return

    const collection = new Collection({
      name: 'site_assets',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      fields: [
        { name: 'name', type: 'text', required: true, max: 60 },
        {
          name: 'file',
          type: 'file',
          maxSelect: 1,
          maxSize: 5242880,
          mimeTypes: ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'],
          thumbs: [],
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_site_assets_name ON site_assets (name)'],
    })
    app.save(collection)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('site_assets')
      app.delete(col)
    } catch (_) {
      // não existia
    }
  },
)
