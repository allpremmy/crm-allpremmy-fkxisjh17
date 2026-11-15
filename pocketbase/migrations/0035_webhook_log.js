// 0035 — log de webhooks recebidos.
//
// POR QUE: antes de ligar a Bagy ao GA4 por Measurement Protocol, preciso ver
// o FORMATO REAL do payload que ela envia. Sem isso eu chutaria os nomes dos
// campos (code? order_id? total?) e a integracao falharia em silencio.
//
// Esta colecao guarda o payload cru de cada evento. Depois de conferir o
// formato, eu escrevo o envio ao GA4 e esta colecao passa a ser auditoria.
migrate(
  (app) => {
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'

    let existe = null
    try {
      existe = app.findCollectionByNameOrId('webhook_log')
    } catch (_) {
      existe = null
    }

    if (!existe) {
      app.save(
        new Collection({
          name: 'webhook_log',
          type: 'base',
          listRule: ADMIN,
          viewRule: ADMIN,
          createRule: null, // só o servidor grava (rota com segredo)
          updateRule: ADMIN,
          deleteRule: ADMIN,
          fields: [
            { name: 'origem', type: 'text', max: 40 },
            { name: 'evento', type: 'text', max: 60 },
            { name: 'payload', type: 'text', max: 20000 },
            { name: 'recebido_em', type: 'date' },
            { name: 'processado', type: 'bool' },
            { name: 'erro', type: 'text', max: 500 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE INDEX idx_webhook_origem ON webhook_log (origem)',
            'CREATE INDEX idx_webhook_evento ON webhook_log (evento)',
          ],
        }),
      )
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('webhook_log'))
    } catch (_) {}
  },
)
