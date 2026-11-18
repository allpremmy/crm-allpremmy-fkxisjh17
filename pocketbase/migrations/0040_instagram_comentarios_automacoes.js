// 0040 — Comentarios do Instagram e registro de automacoes.
//
// DUAS COLECOES:
//   instagram_comentarios — cada comentario capturado, com flag de respondido
//   instagram_automacoes  — uma linha por automacao (ligada/desligada + texto)
//
// POR QUE O REGISTRO DE AUTOMACAO IMPORTA: o dono pediu mensagem automatica
// para quem segue a loja. Automacao de resposta e o tipo de coisa que, sem
// controle, queima a conta do Instagram. Por isso:
//   - o texto aprovado fica gravado aqui, nao escondido no codigo
//   - liga/desliga em 1 clique, pela tela
//   - conta as execucoes, para dar para avaliar se funciona
//
// As automacoes nascem DESLIGADAS. Nada e enviado sem o dono ligar.
migrate(
  (app) => {
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'

    // ---------------- comentarios ----------------
    let temCom = null
    try {
      temCom = app.findCollectionByNameOrId('instagram_comentarios')
    } catch (_) {
      temCom = null
    }

    if (!temCom) {
      app.save(
        new Collection({
          name: 'instagram_comentarios',
          type: 'base',
          listRule: ADMIN,
          viewRule: ADMIN,
          createRule: null,
          updateRule: ADMIN,
          deleteRule: null,
          fields: [
            { name: 'comment_id', type: 'text', max: 200, required: true },
            { name: 'media_id', type: 'text', max: 200 },
            { name: 'autor', type: 'text', max: 200 },
            { name: 'texto', type: 'text', max: 2000 },
            { name: 'comentado_em', type: 'date' },
            { name: 'respondido', type: 'bool' },
            { name: 'resposta', type: 'text', max: 1000 },
            { name: 'respondido_em', type: 'date' },
            { name: 'respondido_por', type: 'text', max: 120 },
            { name: 'tem_pergunta', type: 'bool' },
            { name: 'tem_link_perfil', type: 'bool' },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_ig_com_id ON instagram_comentarios (comment_id)',
            'CREATE INDEX idx_ig_com_resp ON instagram_comentarios (respondido)',
          ],
        }),
      )
    }

    // ---------------- automacoes ----------------
    let temAut = null
    try {
      temAut = app.findCollectionByNameOrId('instagram_automacoes')
    } catch (_) {
      temAut = null
    }

    if (!temAut) {
      app.save(
        new Collection({
          name: 'instagram_automacoes',
          type: 'base',
          listRule: ADMIN,
          viewRule: ADMIN,
          createRule: null,
          updateRule: ADMIN,
          deleteRule: null,
          fields: [
            { name: 'chave', type: 'text', max: 60, required: true },
            { name: 'nome', type: 'text', max: 120 },
            { name: 'descricao', type: 'text', max: 500 },
            { name: 'ligada', type: 'bool' },
            { name: 'texto', type: 'text', max: 900 },
            { name: 'ultima_execucao', type: 'date' },
            { name: 'execucoes', type: 'number', min: 0, onlyInt: true },
            { name: 'observacao', type: 'text', max: 500 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: ['CREATE UNIQUE INDEX idx_ig_aut_chave ON instagram_automacoes (chave)'],
        }),
      )

      // seed: nascem DESLIGADAS, com o texto que o dono propôs
      const seed = [
        {
          chave: 'novo_seguidor',
          nome: 'Mensagem para quem começa a seguir',
          descricao:
            'Enviada por DM quando alguém passa a seguir o perfil. A Meta permite mensagem para quem seguiu recentemente.',
          texto:
            'Valeu por seguir! 🎁 Quem me diz qual produto gostou recebe as condições especiais primeiro. Então: o que chamou sua atenção?',
          obs: 'Depende de webhook de follow. Ligar só depois de testar.',
        },
        {
          chave: 'comentario_preco',
          nome: 'Responder comentário que pergunta preço',
          descricao: 'Resposta pública a comentário com "quanto", "preço", "valor".',
          texto:
            'Oi! Te mando os valores no direct agora 👉 e o site é allpremmy.com.br. Temos na loja da Nova Metrópole também.',
          obs: 'Resposta pública — usar texto curto e sem promessa que não se cumpre.',
        },
        {
          chave: 'comentario_geral',
          nome: 'Agradecer comentário comum',
          descricao: 'Resposta pública simples para comentário que não é pergunta.',
          texto: 'Valeu pelo carinho! 🙌 Se quiser ver as peças, é allpremmy.com.br',
          obs: 'Não repetir sempre o mesmo texto — a Meta penaliza resposta repetitiva.',
        },
        {
          chave: 'direct_sem_resposta',
          nome: 'Avisar quando o direct está parado',
          descricao: 'Se uma conversa passa de 6h sem resposta, avisa o dono.',
          texto: '',
          obs: 'Isso é para você, não para o cliente. Só notifica.',
        },
        {
          chave: 'fora_do_horario',
          nome: 'Resposta automática fora do horário',
          descricao: 'Fora de seg a sáb 9-12/15-20, avisa que responde no próximo horário.',
          texto:
            'Oi! Aqui é a AllPremmy. Estamos fora do horário de atendimento (seg a sáb, 9h-12h e 15h-20h). Deixe sua mensagem que te respondo assim que abrir.',
          obs: 'Horário real confirmado pelo dono em 14/11.',
        },
      ]

      for (let i = 0; i < seed.length; i++) {
        const s = seed[i]
        const col = app.findCollectionByNameOrId('instagram_automacoes')
        const rec = new Record(col)
        rec.set('chave', s.chave)
        rec.set('nome', s.nome)
        rec.set('descricao', s.descricao)
        rec.set('ligada', false)
        rec.set('texto', s.texto)
        rec.set('execucoes', 0)
        rec.set('observacao', s.obs)
        try {
          app.save(rec)
        } catch (_) {}
      }
    }

    try {
      app.logger().info('0040 instagram comentarios e automacoes', 'ok', 'true')
    } catch (_) {}
  },
  (app) => {
    ;['instagram_automacoes', 'instagram_comentarios'].forEach(function (n) {
      try {
        app.delete(app.findCollectionByNameOrId(n))
      } catch (_) {}
    })
  },
)
