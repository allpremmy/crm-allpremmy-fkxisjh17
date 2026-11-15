// 0037 — registro do estado do pixel, verificado pelo navegador.
//
// O site tem WAF e bloqueia leitura de servidor. Quem verifica é o navegador
// (o agente) e grava o resultado aqui, para o diagnóstico ficar auditável em vez
// de perdido numa conversa.
migrate(
  (app) => {
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'

    let existe = null
    try {
      existe = app.findCollectionByNameOrId('pixel_status')
    } catch (_) {
      existe = null
    }

    if (!existe) {
      app.save(
        new Collection({
          name: 'pixel_status',
          type: 'base',
          listRule: ADMIN,
          viewRule: ADMIN,
          createRule: null, // só o servidor grava
          updateRule: null,
          deleteRule: ADMIN,
          fields: [
            { name: 'pixel_id', type: 'text', max: 40 },
            { name: 'conta', type: 'text', max: 40 },
            { name: 'init_real', type: 'bool' },
            { name: 'init_vazio', type: 'bool' },
            { name: 'qtd_init', type: 'number', min: 0, onlyInt: true },
            { name: 'tem_pageview', type: 'bool' },
            { name: 'tem_fbevents', type: 'bool' },
            { name: 'pixels_na_conta', type: 'number', min: 0, onlyInt: true },
            { name: 'ultimo_disparo', type: 'text', max: 40 },
            { name: 'veredito', type: 'text', max: 300 },
            { name: 'proximo_passo', type: 'text', max: 500 },
            { name: 'verificado_em', type: 'date' },
            { name: 'verificado_por', type: 'text', max: 80 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
        }),
      )
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('pixel_status'))
    } catch (_) {}
  },
)
