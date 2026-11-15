// Migração 0047 — FASE 3: vitrine da home, "monte o look", seleção AllPremmy
// e fluxo de presente.
//
// O QUE ESTA MIGRAÇÃO RESOLVE
// A home do app hoje é uma grade de produtos com filtro. Os três concorrentes
// (Aramis, Reserva, Hering) abrem com VITRINE EDITORIAL: blocos de campanha,
// vídeo curto, seleção exclusiva. Grade é catálogo; vitrine é decisão de
// compra. Esta é a diferença entre o app parecer loja e parecer bula.
//
// POR QUE VITRINE VEM DO SERVIDOR (e não fixa no app)
// Campanha muda toda semana. Se os blocos morassem no código do app, trocar a
// vitrine exigiria build novo e nova análise do Google a cada vez. Do servidor,
// o dono troca pela tela do CRM e o app atualiza na hora — sem republicar.

migrate(
  (app) => {
    const products = app.findCollectionByNameOrId('products')
    const orders = app.findCollectionByNameOrId('orders')

    // ---------------------------------------------------------------
    // 1) VITRINE — blocos ordenados da home
    // ---------------------------------------------------------------
    // tipo define COMO o bloco se desenha:
    //   banner     -> imagem larga + link (campanha)
    //   video      -> vídeo curto na primeira dobra
    //   prateleira -> fileira horizontal de produtos
    //   colecao    -> produtos de uma categoria escolhida à mão
    //   look       -> um look completo (item de look)
    const vitrine = new Collection({
      name: 'app_vitrine',
      type: 'base',
      fields: [
        { name: 'titulo', type: 'text', max: 80 },
        { name: 'subtitulo', type: 'text', max: 160 },
        {
          name: 'tipo',
          type: 'select',
          maxSelect: 1,
          values: ['banner', 'video', 'prateleira', 'colecao', 'look'],
          required: true,
        },
        // imagem do banner ou capa do vídeo
        { name: 'imagem', type: 'text', max: 500 },
        // url do vídeo curto (mp4). Vazio = bloco não aparece.
        { name: 'video_url', type: 'text', max: 500 },
        // para onde o toque leva: categoria, produto ou url
        {
          name: 'destino_tipo',
          type: 'select',
          maxSelect: 1,
          values: ['categoria', 'produto', 'url', 'nenhum'],
        },
        { name: 'destino_valor', type: 'text', max: 300 },
        // quais produtos aparecem no bloco (prateleira/coleção escolhida à mão)
        {
          name: 'produtos',
          type: 'relation',
          maxSelect: 40,
          collectionId: products.id,
          cascadeDelete: false,
        },
        // filtro automático, quando o dono não escolhe produto a produto
        { name: 'filtro_categoria', type: 'text', max: 40 },
        { name: 'filtro_novidade_dias', type: 'number', onlyInt: true, min: 0 },
        { name: 'limite', type: 'number', onlyInt: true, min: 1, max: 40 },
        { name: 'ordem', type: 'number', onlyInt: true },
        { name: 'ativo', type: 'bool' },
        // cor de fundo do bloco, para o app não decidir sozinho
        { name: 'cor_fundo', type: 'text', max: 20 },
      ],
      listRule: '',
      viewRule: '',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      indexes: ['CREATE INDEX idx_vitrine_ordem ON app_vitrine (ativo, ordem)'],
    })
    app.save(vitrine)

    // ---------------------------------------------------------------
    // 2) MONTE O LOOK — combinação sugerida a partir de uma peça
    // ---------------------------------------------------------------
    // A Hering faz isso e é o que aumenta o ticket: quem veio buscar camisa
    // sai com calça. O look é uma entidade própria porque a combinação é
    // curada por vocês, não é aleatória.
    const looks = new Collection({
      name: 'app_looks',
      type: 'base',
      fields: [
        { name: 'nome', type: 'text', max: 80, required: true },
        { name: 'descricao', type: 'text', max: 240 },
        { name: 'imagem', type: 'text', max: 500 },
        {
          name: 'ocasiao',
          type: 'select',
          maxSelect: 1,
          values: [
            'dia_a_dia',
            'trabalho',
            'festa',
            'casamento',
            'praia',
            'igreja',
            'academia',
            'viagem',
          ],
        },
        // peça que dispara o look (a "peça âncora"): quando o cliente abre
        // esta peça, o look aparece na ficha dela
        {
          name: 'produto_ancora',
          type: 'relation',
          maxSelect: 1,
          collectionId: products.id,
          cascadeDelete: false,
        },
        {
          name: 'produtos',
          type: 'relation',
          maxSelect: 12,
          collectionId: products.id,
          cascadeDelete: false,
        },
        { name: 'ativo', type: 'bool' },
        { name: 'ordem', type: 'number', onlyInt: true },
      ],
      listRule: '',
      viewRule: '',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      indexes: [
        'CREATE INDEX idx_looks_ancora ON app_looks (produto_ancora, ativo)',
        'CREATE INDEX idx_looks_ordem ON app_looks (ativo, ordem)',
      ],
    })
    app.save(looks)

    // ---------------------------------------------------------------
    // 3) SELEÇÃO ALLPREMMY — peça exclusiva do app, com preço próprio
    // ---------------------------------------------------------------
    // A Hering tem "seleção exclusiva". Aqui é ao contrário do desconto: a
    // peça exclusiva pode ter preço DIFERENTE do catálogo do site, porque a
    // condição é do app. Campo opcional: vazio = usa o preço normal.
    const campoExclusivo = new Field({
      name: 'exclusivo_app',
      type: 'bool',
    })
    products.fields.add(campoExclusivo)

    const campoPrecoApp = new Field({
      name: 'preco_app',
      type: 'number',
      min: 0,
      onlyInt: false,
    })
    products.fields.add(campoPrecoApp)

    const campoTextoExclusivo = new Field({
      name: 'selo_app',
      type: 'text',
      max: 40,
    })
    products.fields.add(campoTextoExclusivo)
    app.save(products)

    // ---------------------------------------------------------------
    // 4) FLUXO DE PRESENTE no pedido
    // ---------------------------------------------------------------
    // Presente muda DUAS coisas de verdade: não pode vir com nota fiscal com
    // preço (quem recebe não deve ver o valor) e precisa de embalagem. Por
    // isso é campo do pedido, não observação solta.
    const novos = [
      ['presente', 'bool'],
      ['presente_mensagem', 'text'],
      ['presente_embalagem', 'bool'],
      ['presente_remetente', 'text'],
    ]
    for (const [nome, tipo] of novos) {
      const f = new Field({
        name: nome,
        type: tipo,
        max: tipo === 'text' ? 300 : undefined,
      })
      orders.fields.add(f)
    }
    app.save(orders)

    // ---------------------------------------------------------------
    // 5) NOTIFICAÇÃO DE NOVIDADE por categoria
    // ---------------------------------------------------------------
    // O cliente diz em que categoria quer ser avisado. Não é push (o app não
    // tem infraestrutura de push ainda): é fila de aviso, que o CRM dispara
    // por WhatsApp — canal que já funciona e que ele lê de verdade.
    const avisos = new Collection({
      name: 'app_avisos',
      type: 'base',
      fields: [
        {
          name: 'owner',
          type: 'relation',
          maxSelect: 1,
          collectionId: '_pb_users_auth_',
          cascadeDelete: true,
        },
        { name: 'phone_digits', type: 'text', max: 20 },
        { name: 'categoria', type: 'text', max: 40, required: true },
        { name: 'ativo', type: 'bool' },
        { name: 'avisado_em', type: 'date' },
      ],
      listRule: '@request.auth.id != "" && owner = @request.auth.id',
      viewRule: '@request.auth.id != "" && owner = @request.auth.id',
      createRule: '@request.auth.id != "" && @request.body.owner = @request.auth.id',
      updateRule: '@request.auth.id != "" && owner = @request.auth.id',
      deleteRule: '@request.auth.id != "" && owner = @request.auth.id',
      indexes: ['CREATE UNIQUE INDEX idx_avisos_unique ON app_avisos (owner, categoria)'],
    })
    app.save(avisos)
  },
  (app) => {
    for (const nome of ['app_avisos', 'app_looks', 'app_vitrine']) {
      try {
        app.delete(app.findCollectionByNameOrId(nome))
      } catch (_) {}
    }
    try {
      const p = app.findCollectionByNameOrId('products')
      for (const f of ['exclusivo_app', 'preco_app', 'selo_app']) {
        if (p.fields.getByName(f)) p.fields.removeByName(f)
      }
      app.save(p)
    } catch (_) {}
    try {
      const o = app.findCollectionByNameOrId('orders')
      for (const f of [
        'presente',
        'presente_mensagem',
        'presente_embalagem',
        'presente_remetente',
      ]) {
        if (o.fields.getByName(f)) o.fields.removeByName(f)
      }
      app.save(o)
    } catch (_) {}
  },
)
