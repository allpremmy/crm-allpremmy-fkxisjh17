// 0029 — Pós-venda com NPS/CSAT (missao item 5).
//
// O QUE A MISSAO PEDE: "NPS/CSAT automatico; detrator vira tarefa do dono no
// mesmo dia".
//
// COMO FUNCIONA:
//   - `nps_surveys` guarda cada pesquisa enviada e a resposta
//   - a pesquisa sai 3 dias depois da entrega (tempo de o cliente usar o produto)
//   - nota 0-6 = detrator -> cria tarefa para o DONO no mesmo dia
//   - nota 7-8 = neutro  -> entra em lista de follow-up
//   - nota 9-10 = promotor -> pedido de avaliacao no Google
//
// NPS classico: "de 0 a 10, qual a chance de voce indicar a AllPremmy a um amigo?"
// CSAT: pergunta separada sobre a compra (1 a 5), para separar "produto" de "atendimento".
//
// Nada e enviado por esta migracao: so a estrutura.
migrate(
  (app) => {
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'
    const AUTH = '@request.auth.id != ""'

    let existe = null
    try {
      existe = app.findCollectionByNameOrId('nps_surveys')
    } catch (_) {
      existe = null
    }

    if (!existe) {
      app.save(
        new Collection({
          name: 'nps_surveys',
          type: 'base',
          listRule: AUTH,
          viewRule: AUTH,
          createRule: ADMIN,
          updateRule: ADMIN,
          deleteRule: null, // pesquisa respondida e historico, nao se apaga
          fields: [
            {
              name: 'contact',
              type: 'relation',
              collectionId: app.findCollectionByNameOrId('contacts').id,
              maxSelect: 1,
              cascadeDelete: false,
              required: true,
            },
            {
              name: 'order',
              type: 'relation',
              collectionId: app.findCollectionByNameOrId('orders').id,
              maxSelect: 1,
              cascadeDelete: false,
            },
            {
              name: 'tipo',
              type: 'select',
              maxSelect: 1,
              values: ['nps', 'csat'],
            },
            {
              name: 'status',
              type: 'select',
              maxSelect: 1,
              required: true,
              values: ['a_enviar', 'enviado', 'respondido', 'expirado', 'recusado'],
            },
            { name: 'enviado_em', type: 'date' },
            { name: 'respondido_em', type: 'date' },
            // NPS: 0 a 10. CSAT: 1 a 5. O campo aceita os dois; o tipo diz qual e.
            { name: 'nota', type: 'number', min: 0, max: 10, onlyInt: true },
            {
              name: 'classificacao',
              type: 'select',
              maxSelect: 1,
              values: ['detrator', 'neutro', 'promotor', 'satisfeito', 'insatisfeito'],
            },
            { name: 'comentario', type: 'text', max: 2000 },
            { name: 'canal', type: 'text', max: 40 },
            // trilha do que foi feito com a resposta
            { name: 'tarefa_criada', type: 'bool' },
            { name: 'respondido_por', type: 'text', max: 120 },
            { name: 'observacao', type: 'text', max: 2000 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE INDEX idx_nps_contact ON nps_surveys (contact)',
            'CREATE INDEX idx_nps_status ON nps_surveys (status)',
            'CREATE INDEX idx_nps_classif ON nps_surveys (classificacao)',
            'CREATE INDEX idx_nps_respondido ON nps_surveys (respondido_em)',
          ],
        }),
      )
    }

    // ---- campos de NPS no contato, para leitura rapida ----
    try {
      const contacts = app.findCollectionByNameOrId('contacts')
      ;[
        { name: 'nps_ultimo', type: 'number' },
        { name: 'nps_classificacao', type: 'text', max: 20 },
        { name: 'nps_respondido_em', type: 'date' },
        { name: 'nps_pesquisas', type: 'number' },
      ].forEach(function (f) {
        if (contacts.fields.getByName(f.name)) return
        if (f.type === 'date') contacts.fields.add(new DateField({ name: f.name }))
        else if (f.type === 'number') contacts.fields.add(new NumberField({ name: f.name, min: 0 }))
        else contacts.fields.add(new TextField({ name: f.name, max: f.max }))
      })
      app.save(contacts)
    } catch (err) {
      app.logger().warn('0029 contacts nps', 'err', String(err).slice(0, 200))
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('nps_surveys'))
    } catch (_) {}
  },
)
