// 0039 — Integração de frete com Melhor Envio / SuperFrete (14/11/2026).
//
// O dono pediu "meios de envio de verdade" em vez da tabela de CEP provisória.
// A tabela de faixas continua existindo como PLANO B (quando o provedor falha),
// mas o cálculo passa a vir da transportadora.
//
// Por que uma coleção de configuração e não segredo fixo: o dono precisa poder
// colar o token, o CEP de origem e as medidas-padrão sem depender de mim.
migrate(
  (app) => {
    const cfg = new Collection({
      name: 'shipping_settings',
      type: 'base',
      listRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      viewRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
    })
    // 'melhor_envio' | 'superfrete' | 'tabela'
    cfg.fields.add(
      new SelectField({
        name: 'provedor',
        maxSelect: 1,
        values: ['tabela', 'melhor_envio', 'superfrete'],
      }),
    )
    cfg.fields.add(new BoolField({ name: 'ativo' }))
    cfg.fields.add(new TextField({ name: 'token', max: 4000 }))
    cfg.fields.add(new TextField({ name: 'cep_origem', max: 9 }))
    cfg.fields.add(new TextField({ name: 'user_agent', max: 200 }))
    cfg.fields.add(new BoolField({ name: 'sandbox' }))
    // medidas-padrão do pacote (cm e kg) — usadas quando o produto não tem
    cfg.fields.add(new NumberField({ name: 'peso_padrao', min: 0 }))
    cfg.fields.add(new NumberField({ name: 'altura_padrao', min: 0 }))
    cfg.fields.add(new NumberField({ name: 'largura_padrao', min: 0 }))
    cfg.fields.add(new NumberField({ name: 'comprimento_padrao', min: 0 }))
    cfg.fields.add(new NumberField({ name: 'frete_gratis_acima', min: 0 }))
    cfg.fields.add(new NumberField({ name: 'margem_pct', min: 0 }))
    cfg.fields.add(new BoolField({ name: 'somar_margem' }))
    cfg.fields.add(new TextField({ name: 'ultimo_erro', max: 500 }))
    cfg.fields.add(new DateField({ name: 'ultimo_teste' }))
    cfg.fields.add(new TextField({ name: 'atualizado_por', max: 120 }))
    app.save(cfg)

    // registro único de configuração
    if (app.findRecordsByFilter('shipping_settings', 'id != ""', '', 1, 0).length === 0) {
      const r = new Record(cfg)
      r.set('provedor', 'tabela') // começa na tabela provisória até o token chegar
      r.set('ativo', true)
      r.set('cep_origem', '') // dono preenche
      r.set('user_agent', 'AllPremmy CRM (contato@allpremmy.com.br)')
      r.set('sandbox', false)
      r.set('peso_padrao', 0.3)
      r.set('altura_padrao', 6)
      r.set('largura_padrao', 24)
      r.set('comprimento_padrao', 30)
      r.set('frete_gratis_acima', 0)
      r.set('margem_pct', 0)
      r.set('somar_margem', false)
      app.save(r)
    }

    // medidas no produto (para peso/dimensao reais por peca)
    const prod = app.findCollectionByNameOrId('products')
    ;[
      { n: 'peso_kg', min: 0 },
      { n: 'altura_cm', min: 0 },
      { n: 'largura_cm', min: 0 },
      { n: 'comprimento_cm', min: 0 },
    ].forEach(function (f) {
      if (!prod.fields.getByName(f.n)) {
        prod.fields.add(new NumberField({ name: f.n, min: f.min }))
      }
    })
    app.save(prod)

    // guarda a cotacao escolhida no pedido, para rastrear divergencia depois
    const pedidos = app.findCollectionByNameOrId('orders')
    if (!pedidos.fields.getByName('frete_provedor')) {
      pedidos.fields.add(new TextField({ name: 'frete_provedor', max: 40 }))
    }
    if (!pedidos.fields.getByName('frete_servico_id')) {
      pedidos.fields.add(new TextField({ name: 'frete_servico_id', max: 40 }))
    }
    if (!pedidos.fields.getByName('frete_servico')) {
      pedidos.fields.add(new TextField({ name: 'frete_servico', max: 80 }))
    }
    if (!pedidos.fields.getByName('frete_transportadora')) {
      pedidos.fields.add(new TextField({ name: 'frete_transportadora', max: 80 }))
    }
    app.save(pedidos)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('shipping_settings'))
    } catch (_) {}
    try {
      const prod = app.findCollectionByNameOrId('products')
      ;['peso_kg', 'altura_cm', 'largura_cm', 'comprimento_cm'].forEach(function (n) {
        try {
          prod.fields.removeByName(n)
        } catch (_) {}
      })
      app.save(prod)
    } catch (_) {}
    try {
      const pedidos = app.findCollectionByNameOrId('orders')
      ;['frete_provedor', 'frete_servico_id', 'frete_servico', 'frete_transportadora'].forEach(
        function (n) {
          try {
            pedidos.fields.removeByName(n)
          } catch (_) {}
        },
      )
      app.save(pedidos)
    } catch (_) {}
  },
)
