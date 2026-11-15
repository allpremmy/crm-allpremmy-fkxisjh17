// 0032 — Cupom de recompra (decisão do dono, 15/11/2026: 10% até R$ 30).
//
// POR QUE ESTE CUPOM EXISTE: a recompra é 3,6% — só 4 de 112 clientes voltam.
// A régua de pós-venda do Atendimento tem um toque em D+90 (coleção nova) que
// precisa de um incentivo para funcionar. Sem cupom, o D+90 vira "olha a
// novidade" e não move o cliente.
//
// REGRA APROVADA: 10% de desconto, com TETO de R$ 30 por pedido.
//   - pedido de R$ 100 -> desconto R$ 10
//   - pedido de R$ 300 -> desconto R$ 30 (10% = 30, bate o teto)
//   - pedido de R$ 500 -> desconto R$ 30 (10% = 50, mas o teto trava em 30)
// O teto é a trava de margem: com margem real de 62,7%, 10% deixa ~52%.
// Em pedido grande o teto evita dar desconto que não era necessário para
// o cliente fechar.
//
// O cupom é NOMINAL (um por cliente) e de uso único — não é cupom de vitrine.
migrate(
  (app) => {
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'
    const AUTH = '@request.auth.id != ""'

    let existe = null
    try {
      existe = app.findCollectionByNameOrId('cupons')
    } catch (_) {
      existe = null
    }

    if (!existe) {
      app.save(
        new Collection({
          name: 'cupons',
          type: 'base',
          listRule: AUTH,
          viewRule: AUTH,
          createRule: ADMIN,
          updateRule: ADMIN,
          deleteRule: null, // cupom emitido é histórico
          fields: [
            { name: 'codigo', type: 'text', max: 30, required: true },
            {
              name: 'contact',
              type: 'relation',
              collectionId: app.findCollectionByNameOrId('contacts').id,
              maxSelect: 1,
              cascadeDelete: false,
            },
            {
              name: 'regra',
              type: 'select',
              maxSelect: 1,
              values: ['recompra_90d', 'aniversario', 'manual', 'primeira_compra'],
            },
            { name: 'desconto_pct', type: 'number', min: 0, max: 100 },
            { name: 'desconto_teto', type: 'number', min: 0 },
            { name: 'valor_minimo', type: 'number', min: 0 },
            {
              name: 'status',
              type: 'select',
              maxSelect: 1,
              values: ['ativo', 'usado', 'expirado', 'cancelado'],
            },
            { name: 'emitido_em', type: 'date' },
            { name: 'expira_em', type: 'date' },
            { name: 'usado_em', type: 'date' },
            {
              name: 'order',
              type: 'relation',
              collectionId: app.findCollectionByNameOrId('orders').id,
              maxSelect: 1,
              cascadeDelete: false,
            },
            { name: 'valor_desconto_aplicado', type: 'number', min: 0 },
            { name: 'observacao', type: 'text', max: 1000 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_cupons_codigo ON cupons (codigo)',
            'CREATE INDEX idx_cupons_contact ON cupons (contact)',
            'CREATE INDEX idx_cupons_status ON cupons (status)',
          ],
        }),
      )
    }

    // ---- campos do pedido para registrar o cupom usado ----
    try {
      const orders = app.findCollectionByNameOrId('orders')
      if (!orders.fields.getByName('cupom_codigo')) {
        orders.fields.add(new TextField({ name: 'cupom_codigo', max: 30 }))
      }
      if (!orders.fields.getByName('cupom_desconto')) {
        orders.fields.add(new NumberField({ name: 'cupom_desconto', min: 0 }))
      }
      app.save(orders)
    } catch (err) {
      app.logger().warn('0032 orders cupom', 'err', String(err).slice(0, 150))
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('cupons'))
    } catch (_) {}
  },
)
