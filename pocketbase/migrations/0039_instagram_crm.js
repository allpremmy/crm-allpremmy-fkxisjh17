// 0039 — Instagram no CRM: conversas e mensagens (missao 1).
//
// O QUE ESTA MIGRACAO CRIA:
//   instagram_conversas  — uma linha por thread (cliente), com ultima mensagem,
//                          contagem, quem respondeu por ultimo e se precisa resposta
//   instagram_mensagens  — cada mensagem, com direcao (recebida/enviada)
//
// POR QUE UMA COLECAO PROPRIA e nao reaproveitar `conversations`: a conversa do
// Instagram tem id proprio (IGSID), janela de 24h para responder e regras da
// Meta. Misturar com WhatsApp/telefone bagunca as duas.
//
// PRIVACIDADE (LGPD): dados de cliente so para atendimento. Acesso restrito a
// admin e atendente; nada e exposto publicamente.
migrate(
  (app) => {
    const AUTH = '@request.auth.id != ""'
    const ADMIN =
      '@request.auth.id != "" && (@request.auth.role = "admin" || @request.auth.role = "atendente")'

    // ---------------- conversas ----------------
    let temConv = null
    try {
      temConv = app.findCollectionByNameOrId('instagram_conversas')
    } catch (_) {
      temConv = null
    }

    if (!temConv) {
      app.save(
        new Collection({
          name: 'instagram_conversas',
          type: 'base',
          listRule: ADMIN,
          viewRule: ADMIN,
          createRule: null, // só o servidor (sincronização) cria
          updateRule: ADMIN,
          deleteRule: null,
          fields: [
            { name: 'thread_id', type: 'text', max: 300, required: true },
            { name: 'ig_user_id', type: 'text', max: 40 }, // nosso perfil
            { name: 'participante_id', type: 'text', max: 40 },
            { name: 'participante_usuario', type: 'text', max: 120 },
            { name: 'participante_nome', type: 'text', max: 200 },
            {
              name: 'contact',
              type: 'relation',
              collectionId: app.findCollectionByNameOrId('contacts').id,
              maxSelect: 1,
              cascadeDelete: false,
            },
            { name: 'ultima_mensagem', type: 'text', max: 2000 },
            { name: 'ultima_em', type: 'date' },
            { name: 'ultima_de_mim', type: 'bool' },
            { name: 'qtd_mensagens', type: 'number', min: 0, onlyInt: true },
            { name: 'precisa_resposta', type: 'bool' },
            {
              name: 'status',
              type: 'select',
              maxSelect: 1,
              values: ['nova', 'em_atendimento', 'respondida', 'arquivada'],
            },
            { name: 'janela_aberta_ate', type: 'date' }, // 24h da Meta
            { name: 'atendente', type: 'text', max: 120 },
            { name: 'observacao', type: 'text', max: 2000 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_ig_conv_thread ON instagram_conversas (thread_id)',
            'CREATE INDEX idx_ig_conv_precisa ON instagram_conversas (precisa_resposta)',
            'CREATE INDEX idx_ig_conv_ultima ON instagram_conversas (ultima_em)',
          ],
        }),
      )
    }

    // ---------------- mensagens ----------------
    let temMsg = null
    try {
      temMsg = app.findCollectionByNameOrId('instagram_mensagens')
    } catch (_) {
      temMsg = null
    }

    if (!temMsg) {
      app.save(
        new Collection({
          name: 'instagram_mensagens',
          type: 'base',
          listRule: ADMIN,
          viewRule: ADMIN,
          createRule: null,
          updateRule: ADMIN,
          deleteRule: null,
          fields: [
            { name: 'msg_id', type: 'text', max: 400, required: true },
            {
              name: 'conversa',
              type: 'relation',
              collectionId: app.findCollectionByNameOrId('instagram_conversas').id,
              maxSelect: 1,
              cascadeDelete: true,
            },
            {
              name: 'direcao',
              type: 'select',
              maxSelect: 1,
              values: ['recebida', 'enviada'],
            },
            { name: 'texto', type: 'text', max: 4000 },
            { name: 'de_usuario', type: 'text', max: 120 },
            { name: 'para_usuario', type: 'text', max: 120 },
            {
              name: 'tipo',
              type: 'select',
              maxSelect: 1,
              values: ['texto', 'imagem', 'video', 'audio', 'arquivo', 'story_mention', 'outro'],
            },
            { name: 'enviada_em', type: 'date' },
            { name: 'lida', type: 'bool' },
            { name: 'respondida_por', type: 'text', max: 120 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_ig_msg_id ON instagram_mensagens (msg_id)',
            'CREATE INDEX idx_ig_msg_conversa ON instagram_mensagens (conversa)',
            'CREATE INDEX idx_ig_msg_data ON instagram_mensagens (enviada_em)',
          ],
        }),
      )
    }

    try {
      app.logger().info('0039 instagram criado', 'ok', 'true')
    } catch (_) {}
  },
  (app) => {
    ;['instagram_mensagens', 'instagram_conversas'].forEach(function (n) {
      try {
        app.delete(app.findCollectionByNameOrId(n))
      } catch (_) {}
    })
  },
)
