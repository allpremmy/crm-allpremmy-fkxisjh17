// 0038 — Fase 1 do app (padrão Aramis/Reserva/Hering), autorizada em 14/11/2026.
//
// O que cria:
//   1. store_units  — as 2 lojas físicas com CEP e horário, para "retirar na loja"
//   2. shipping_zones — faixas de CEP -> valor e prazo (frete simulado no app)
//   3. waitlist     — "avise-me quando chegar" para peça esgotada
//   4. orders: campos de entrega e rastreio (retirada, frete, etapa, código de rastreio)
//
// Regra de negócio do frete NÃO é inventada: começa com uma tabela conservadora
// marcada como pendente de validação pelo dono (ver artifacts).
migrate(
  (app) => {
    // ---------- 1) lojas físicas ----------
    const lojas = new Collection({
      name: 'store_units',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
    })
    lojas.fields.add(new TextField({ name: 'nome', required: true, max: 120 }))
    lojas.fields.add(new TextField({ name: 'endereco', max: 200 }))
    lojas.fields.add(new TextField({ name: 'bairro', max: 80 }))
    lojas.fields.add(new TextField({ name: 'cidade', max: 80 }))
    lojas.fields.add(new TextField({ name: 'uf', max: 2 }))
    lojas.fields.add(new TextField({ name: 'cep', max: 9 }))
    lojas.fields.add(new TextField({ name: 'telefone', max: 30 }))
    lojas.fields.add(new TextField({ name: 'horario', max: 200 }))
    lojas.fields.add(new NumberField({ name: 'ordem', min: 0 }))
    lojas.fields.add(new BoolField({ name: 'ativa' }))
    lojas.fields.add(new BoolField({ name: 'retirada' }))
    lojas.fields.add(new TextField({ name: 'observacao', max: 300 }))
    app.save(lojas)

    // as duas lojas reais (endereços confirmados pelo dono)
    const seedLoja = function (dados) {
      try {
        app.findFirstRecordByFilter('store_units', 'nome = {:n}', { n: dados.nome })
        return
      } catch (_) {}
      const r = new Record(lojas)
      r.set('nome', dados.nome)
      r.set('endereco', dados.endereco)
      r.set('bairro', dados.bairro)
      r.set('cidade', 'Caucaia')
      r.set('uf', 'CE')
      r.set('cep', dados.cep || '')
      r.set('telefone', '85 99612-2705')
      r.set('horario', dados.horario)
      r.set('ordem', dados.ordem)
      r.set('ativa', true)
      r.set('retirada', true)
      r.set('observacao', dados.observacao || '')
      app.save(r)
    }
    seedLoja({
      nome: 'AllPremmy — Nova Metrópole',
      endereco: 'Rua 345, 2',
      bairro: 'Nova Metrópole',
      horario: 'Seg a sáb — confirmar horário com a loja',
      ordem: 1,
      observacao: 'Matriz',
    })
    seedLoja({
      nome: 'AllPremmy — Shopping Jurema',
      endereco: 'Av. São Vicente de Paula, 101',
      bairro: 'Jurema',
      horario: 'Seg a sáb — horário do Shopping Jurema',
      ordem: 2,
      observacao: 'Dentro do Shopping Jurema',
    })

    // ---------- 2) faixas de frete ----------
    const zonas = new Collection({
      name: 'shipping_zones',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
    })
    zonas.fields.add(new TextField({ name: 'nome', required: true, max: 80 }))
    zonas.fields.add(new TextField({ name: 'cep_prefixo', max: 5 }))
    zonas.fields.add(new NumberField({ name: 'valor', min: 0 }))
    zonas.fields.add(new NumberField({ name: 'prazo_dias', min: 0, onlyInt: true }))
    zonas.fields.add(new NumberField({ name: 'frete_gratis_acima', min: 0 }))
    zonas.fields.add(new BoolField({ name: 'retirada_loja' }))
    zonas.fields.add(new NumberField({ name: 'ordem', min: 0 }))
    zonas.fields.add(new BoolField({ name: 'ativa' }))
    app.save(zonas)

    const seedZona = function (d) {
      try {
        app.findFirstRecordByFilter('shipping_zones', 'nome = {:n}', { n: d.nome })
        return
      } catch (_) {}
      const r = new Record(zonas)
      r.set('nome', d.nome)
      r.set('cep_prefixo', d.prefixo || '')
      r.set('valor', d.valor)
      r.set('prazo_dias', d.prazo)
      r.set('frete_gratis_acima', d.gratis || 0)
      r.set('retirada_loja', !!d.retirada)
      r.set('ordem', d.ordem)
      r.set('ativa', true)
      app.save(r)
    }
    // valores PROVISÓRIOS, marcados para o dono confirmar (ver artifacts)
    seedZona({ nome: 'Retirar na loja (Caucaia)', valor: 0, prazo: 1, retirada: true, ordem: 1 })
    seedZona({ nome: 'Caucaia e região (CE)', prefixo: '616', valor: 12, prazo: 2, ordem: 2 })
    seedZona({
      nome: 'Fortaleza e região metropolitana',
      prefixo: '60',
      valor: 18,
      prazo: 3,
      ordem: 3,
    })
    seedZona({ nome: 'Ceará — interior', prefixo: '6', valor: 28, prazo: 5, ordem: 4 })
    seedZona({ nome: 'Nordeste', prefixo: '5', valor: 38, prazo: 7, ordem: 5 })
    seedZona({ nome: 'Norte', prefixo: '6', valor: 45, prazo: 9, ordem: 6 })
    seedZona({ nome: 'Sudeste', prefixo: '0', valor: 42, prazo: 8, ordem: 7 })
    seedZona({ nome: 'Sul e Centro-Oeste', prefixo: '8', valor: 48, prazo: 9, ordem: 8 })

    // ---------- 3) avise-me quando chegar ----------
    // A lista "avise-me" é criada pelo próprio app (cliente anônimo), então a
    // createRule é aberta; leitura fica só para admin e para quem tem o token.
    const lista = new Collection({
      name: 'waitlist',
      type: 'base',
      listRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      viewRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      createRule: '',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
    })
    lista.fields.add(
      new RelationField({
        name: 'produto',
        required: true,
        maxSelect: 1,
        collectionId: app.findCollectionByNameOrId('products').id,
      }),
    )
    lista.fields.add(new TextField({ name: 'tamanho', max: 10 }))
    lista.fields.add(new TextField({ name: 'nome', max: 120 }))
    lista.fields.add(new TextField({ name: 'telefone', max: 30 }))
    lista.fields.add(new TextField({ name: 'phone_digits', max: 20 }))
    lista.fields.add(new TextField({ name: 'email', max: 120 }))
    lista.fields.add(new TextField({ name: 'origem', max: 20 }))
    lista.fields.add(new BoolField({ name: 'avisado' }))
    lista.fields.add(new DateField({ name: 'avisado_em' }))
    lista.fields.add(
      new RelationField({
        name: 'contact',
        maxSelect: 1,
        collectionId: app.findCollectionByNameOrId('contacts').id,
      }),
    )
    lista.fields.add(new TextField({ name: 'token', max: 40 }))
    app.save(lista)
    lista.indexes = lista.indexes.concat([
      'CREATE INDEX idx_waitlist_produto ON waitlist (produto)',
      'CREATE INDEX idx_waitlist_phone ON waitlist (phone_digits)',
    ])
    app.save(lista)

    // ---------- 4) pedido: entrega e rastreio ----------
    const pedidos = app.findCollectionByNameOrId('orders')
    if (!pedidos.fields.getByName('entrega_tipo')) {
      const selEntrega = new SelectField({
        name: 'entrega_tipo',
        maxSelect: 1,
        values: ['entrega', 'retirada'],
      })
      pedidos.fields.add(selEntrega)
    }
    if (!pedidos.fields.getByName('store_unit')) {
      pedidos.fields.add(
        new RelationField({
          name: 'store_unit',
          maxSelect: 1,
          collectionId: lojas.id,
        }),
      )
    }
    if (!pedidos.fields.getByName('frete_valor'))
      pedidos.fields.add(new NumberField({ name: 'frete_valor', min: 0 }))
    if (!pedidos.fields.getByName('frete_prazo'))
      pedidos.fields.add(new NumberField({ name: 'frete_prazo', min: 0, onlyInt: true }))
    if (!pedidos.fields.getByName('frete_servico'))
      pedidos.fields.add(new TextField({ name: 'frete_servico', max: 80 }))
    if (!pedidos.fields.getByName('cep')) pedidos.fields.add(new TextField({ name: 'cep', max: 9 }))
    if (!pedidos.fields.getByName('endereco'))
      pedidos.fields.add(new TextField({ name: 'endereco', max: 300 }))
    if (!pedidos.fields.getByName('etapa_entrega')) {
      pedidos.fields.add(
        new SelectField({
          name: 'etapa_entrega',
          maxSelect: 1,
          values: ['recebido', 'separacao', 'enviado', 'entregue', 'cancelado'],
        }),
      )
    }
    if (!pedidos.fields.getByName('codigo_rastreio'))
      pedidos.fields.add(new TextField({ name: 'codigo_rastreio', max: 60 }))
    if (!pedidos.fields.getByName('etapa_atualizada_em'))
      pedidos.fields.add(new DateField({ name: 'etapa_atualizada_em' }))
    app.save(pedidos)

    // ---------- 5) histórico de rastreio ----------
    const hist = new Collection({
      name: 'order_tracking',
      type: 'base',
      listRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      viewRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
    })
    hist.fields.add(
      new RelationField({
        name: 'pedido',
        required: true,
        maxSelect: 1,
        collectionId: pedidos.id,
      }),
    )
    hist.fields.add(
      new SelectField({
        name: 'etapa',
        maxSelect: 1,
        values: ['recebido', 'separacao', 'enviado', 'entregue', 'cancelado'],
      }),
    )
    hist.fields.add(new TextField({ name: 'descricao', max: 300 }))
    hist.fields.add(new TextField({ name: 'codigo_rastreio', max: 60 }))
    hist.fields.add(
      new RelationField({
        name: 'owner',
        maxSelect: 1,
        collectionId: '_pb_users_auth_',
      }),
    )
    app.save(hist)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('order_tracking'))
    } catch (_) {}
    try {
      const pedidos = app.findCollectionByNameOrId('orders')
      ;[
        'entrega_tipo',
        'store_unit',
        'frete_valor',
        'frete_prazo',
        'frete_servico',
        'cep',
        'endereco',
        'etapa_entrega',
        'codigo_rastreio',
        'etapa_atualizada_em',
      ].forEach(function (n) {
        try {
          pedidos.fields.removeByName(n)
        } catch (_) {}
      })
      app.save(pedidos)
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('waitlist'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('shipping_zones'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('store_units'))
    } catch (_) {}
  },
)
