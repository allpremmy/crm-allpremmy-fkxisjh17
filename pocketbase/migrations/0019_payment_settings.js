// 0019 — colecao de configuracao de pagamentos.
// Guarda o token do Mercado Pago e as preferencias de cobranca em um lugar
// que o dono consegue editar pela tela do CRM, sem painel tecnico.
// Fechada: nem listar nem ver sem ser admin. O token nunca e devolvido pelo
// backend — a rota de status mascara.
migrate(
  (app) => {
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'

    app.save(
      new Collection({
        name: 'payment_settings',
        type: 'base',
        listRule: ADMIN,
        viewRule: ADMIN,
        createRule: ADMIN,
        updateRule: ADMIN,
        deleteRule: null, // documento unico: nunca se apaga
        fields: [
          { name: 'mp_access_token', type: 'text', max: 500 },
          { name: 'mp_pix_ativo', type: 'bool' },
          { name: 'mp_cartao_ativo', type: 'bool' },
          { name: 'mp_parcelas_max', type: 'number', min: 1, max: 12, onlyInt: true },
          { name: 'mp_public_key', type: 'text', max: 500 },
          { name: 'mp_updated_at', type: 'date' },
          { name: 'mp_updated_by', type: 'text', max: 120 },
          {
            name: 'created',
            type: 'autodate',
            onCreate: true,
            onUpdate: false,
          },
          {
            name: 'updated',
            type: 'autodate',
            onCreate: true,
            onUpdate: true,
          },
        ],
      }),
    )
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('payment_settings'))
    } catch (_) {}
  },
)
