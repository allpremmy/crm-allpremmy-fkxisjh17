// 0021 — chave Pix oficial num lugar so, com o desconto e os canais.
//
// O dono confirmou em 13/11/2026:
//   - a chave de e-mail esta no CNPJ da empresa (nao no CPF)
//   - ele tambem criou uma chave ALEATORIA (mais segura)
//   - o desconto de 5% no Pix vale no APP e no WHATSAPP
//
// Esta colecao guarda a versao oficial para o atendimento consultar em vez de
// cada pessoa mandar a chave que lembrar. Documento unico (deleteRule nulo).
migrate(
  (app) => {
    const TODOS = '@request.auth.id != ""'
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'

    app.save(
      new Collection({
        name: 'pix_settings',
        type: 'base',
        listRule: TODOS,
        viewRule: TODOS,
        createRule: ADMIN,
        updateRule: ADMIN,
        deleteRule: null, // documento unico: nunca se apaga
        fields: [
          { name: 'chave', type: 'text', max: 200 },
          {
            name: 'tipo',
            type: 'select',
            maxSelect: 1,
            values: ['aleatoria', 'email', 'telefone', 'cpf', 'cnpj', 'outro'],
          },
          { name: 'titular', type: 'text', max: 120 }, // de quem e a conta
          { name: 'favorecido', type: 'text', max: 120 }, // nome que aparece no app do banco
          { name: 'banco', type: 'text', max: 80 },
          { name: 'desconto_pix_pct', type: 'number', min: 0, max: 30 },
          { name: 'vale_no_app', type: 'bool' },
          { name: 'vale_no_whatsapp', type: 'bool' },
          { name: 'vale_na_loja', type: 'bool' },
          { name: 'observacao', type: 'text', max: 1000 },
          { name: 'atualizado_em', type: 'date' },
          { name: 'atualizado_por', type: 'text', max: 120 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
      }),
    )
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('pix_settings'))
    } catch (_) {}
  },
)
