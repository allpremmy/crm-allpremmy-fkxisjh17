// Migração 0049 — FASE 4A: prepara o APP DO VENDEDOR.
//
// O que o app do vendedor precisa (padrão Aramis): meta do mês, quanto já fez,
// comissão a receber, a agenda do dia, o histórico do cliente (online + loja) e
// as peças que ele deve oferecer.
//
// O que já existe e é reaproveitado (não recriar):
//   users.role (admin | vendedor) — o acesso é o mesmo do CRM
//   orders.owner / orders.vendedor_nome — a venda já é atribuída a alguém
//   deals.owner — a oportunidade já tem dono
//   goals (period, owner, target_amount, commission_pct) — a meta já existe
//   activities — a agenda já existe
//   contacts (RFM, total_gasto, ultima_compra, tamanho, categorias) — a ficha
//
// O que falta, e esta migração cria:
//   1) vendedor_config — o que cada vendedor recebe (apelido, cor, meta padrão)
//   2) vendas_meta_dia — marco do dia fechado, para o ranking não recalcular
//      o passado quando uma venda é estornada depois
//   3) saque/comissão paga — registrar quando a comissão foi quitada, senão o
//      vendedor vê o mesmo valor acumulado para sempre e perde a confiança no app

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    const orders = app.findCollectionByNameOrId('orders')

    // ---------------------------------------------------------------
    // 1) configuração do vendedor
    // ---------------------------------------------------------------
    const cfg = new Collection({
      name: 'vendedor_config',
      type: 'base',
      fields: [
        {
          name: 'owner',
          type: 'relation',
          maxSelect: 1,
          required: true,
          collectionId: users.id,
          cascadeDelete: true,
        },
        { name: 'apelido', type: 'text', max: 40 },
        // cor do avatar na lista de ranking, para o vendedor se achar rápido
        { name: 'cor', type: 'text', max: 20 },
        // meta mensal padrão: usada quando não houver `goals` para o mês
        { name: 'meta_mensal', type: 'number', min: 0 },
        { name: 'comissao_pct', type: 'number', min: 0, max: 100 },
        // % da meta que já conta como "meio caminho andado"
        { name: 'meta_verde_pct', type: 'number', min: 1, max: 100 },
        { name: 'ativo', type: 'bool' },
      ],
      listRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || owner = @request.auth.id)',
      viewRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || owner = @request.auth.id)',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || owner = @request.auth.id)',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      indexes: ['CREATE UNIQUE INDEX idx_vendedor_config_owner ON vendedor_config (owner)'],
    })
    app.save(cfg)

    // ---------------------------------------------------------------
    // 2) comissão paga (baixa)
    // ---------------------------------------------------------------
    // Sem isso o app mostra "comissão acumulada" que nunca diminui, e o
    // vendedor deixa de confiar no número. Cada linha é um pagamento feito.
    const pagos = new Collection({
      name: 'comissao_paga',
      type: 'base',
      fields: [
        {
          name: 'vendedor',
          type: 'relation',
          maxSelect: 1,
          required: true,
          collectionId: users.id,
          cascadeDelete: true,
        },
        { name: 'periodo', type: 'text', max: 7, required: true }, // AAAA-MM
        { name: 'valor', type: 'number', min: 0, required: true },
        { name: 'pago_em', type: 'date' },
        { name: 'observacao', type: 'text', max: 300 },
        {
          name: 'registrado_por',
          type: 'relation',
          maxSelect: 1,
          collectionId: users.id,
          cascadeDelete: false,
        },
      ],
      listRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || vendedor = @request.auth.id)',
      viewRule:
        '@request.auth.id != "" && (@request.auth.role = "admin" || vendedor = @request.auth.id)',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      indexes: ['CREATE INDEX idx_comissao_periodo ON comissao_paga (vendedor, periodo)'],
    })
    app.save(pagos)

    // ---------------------------------------------------------------
    // 3) campos na venda para o app do vendedor
    // ---------------------------------------------------------------
    // origem_venda separa o que foi venda da LOJA (atendida no balcão) do que
    // veio do app/site sem vendedor. Sem isso, o ranking premia quem só
    // recebeu pedido pronto do site.
    const novoOrigem = new Field({
      name: 'origem_venda',
      type: 'select',
      maxSelect: 1,
      values: ['balcao', 'app', 'site', 'whatsapp', 'atacado', 'outro'],
    })
    if (!orders.fields.getByName('origem_venda')) orders.fields.add(novoOrigem)

    const novoComissao = new Field({
      name: 'comissao_valor',
      type: 'number',
      min: 0,
    })
    if (!orders.fields.getByName('comissao_valor')) orders.fields.add(novoComissao)

    const novoComissaoPct = new Field({
      name: 'comissao_pct_aplicado',
      type: 'number',
      min: 0,
      max: 100,
    })
    if (!orders.fields.getByName('comissao_pct_aplicado')) orders.fields.add(novoComissaoPct)

    app.save(orders)
  },
  (app) => {
    for (const n of ['comissao_paga', 'vendedor_config']) {
      try {
        app.delete(app.findCollectionByNameOrId(n))
      } catch (_) {}
    }
    try {
      const o = app.findCollectionByNameOrId('orders')
      for (const f of ['origem_venda', 'comissao_valor', 'comissao_pct_aplicado']) {
        if (o.fields.getByName(f)) o.fields.removeByName(f)
      }
      app.save(o)
    } catch (_) {}
  },
)
