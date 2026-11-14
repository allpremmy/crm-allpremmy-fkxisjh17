// 0026 — Cashback 2% (aprovado pelo dono em 14/11/2026) e campos de apoio.
//
// DECISAO DO DONO: cashback de 2%, com tres travas:
//   1. teto de acumulo de R$ 50 por cliente
//   2. validade de 90 dias
//   3. resgate minimo de R$ 10
//
// POR QUE 2% E NAO 5% (calculado com dado real antes de construir):
//   faturamento R$ 56.746,94 · ticket R$ 168,89 · 2,18 compras por cliente
//   margem 30-40% (informada pelo dono)
//   2% custa R$ 1.134,94 no periodo = 5,0% a 6,7% do lucro bruto
//   5% custaria R$ 2.837,35 = 12,5% a 16,7% do lucro, e exigiria 48 pedidos
//   novos para empatar. 2% exige 19. Fecha.
//
// O QUE ESTA MIGRACAO FAZ:
//   - cria cashback_ledger: o extrato do saldo (credito e debito, nunca saldo solto)
//   - campos de saldo em contacts para leitura rapida (fonte da verdade e o ledger)
migrate(
  (app) => {
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'
    const AUTH = '@request.auth.id != ""'

    // ---------------- cashback_ledger ----------------
    let existe = null
    try {
      existe = app.findCollectionByNameOrId('cashback_ledger')
    } catch (_) {
      existe = null
    }

    if (!existe) {
      app.save(
        new Collection({
          name: 'cashback_ledger',
          type: 'base',
          // o cliente precisa ver o proprio extrato: leitura autenticada,
          // escrita so admin (o calculo roda no servidor)
          listRule: AUTH,
          viewRule: AUTH,
          createRule: ADMIN,
          updateRule: ADMIN,
          deleteRule: null, // extrato financeiro nao se apaga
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
              required: true,
              values: ['credito', 'debito', 'expiracao', 'estorno', 'ajuste'],
            },
            { name: 'valor', type: 'number', required: true }, // positivo credita, negativo debita
            { name: 'saldo_apos', type: 'number', min: 0 },
            { name: 'motivo', type: 'text', max: 200 },
            { name: 'expira_em', type: 'date' }, // validade do credito (90 dias)
            { name: 'usado_em', type: 'date' },
            { name: 'observacao', type: 'text', max: 500 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE INDEX idx_cashback_contact ON cashback_ledger (contact)',
            'CREATE INDEX idx_cashback_order ON cashback_ledger (order)',
            'CREATE INDEX idx_cashback_expira ON cashback_ledger (expira_em)',
          ],
        }),
      )
    }

    // ---------------- saldo em contacts (leitura rapida) ----------------
    try {
      const contacts = app.findCollectionByNameOrId('contacts')
      ;[
        { name: 'cashback_saldo', type: 'number' },
        { name: 'cashback_total_ganho', type: 'number' },
        { name: 'cashback_total_usado', type: 'number' },
        { name: 'cashback_atualizado_em', type: 'date' },
      ].forEach(function (f) {
        if (contacts.fields.getByName(f.name)) return
        if (f.type === 'date') contacts.fields.add(new DateField({ name: f.name }))
        else contacts.fields.add(new NumberField({ name: f.name, min: 0 }))
      })
      app.save(contacts)
    } catch (err) {
      app.logger().warn('0026 contacts cashback', 'err', String(err).slice(0, 200))
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('cashback_ledger'))
    } catch (_) {}
  },
)
