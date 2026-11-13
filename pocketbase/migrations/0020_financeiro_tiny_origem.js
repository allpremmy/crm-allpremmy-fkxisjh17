// 0020 — prepara o financeiro para importar do Tiny, com seguranca.
//
// Duas coisas, ambas AUTORIZADAS pelo dono em 13/11/2026:
//
// (1) FECHAR O FINANCEIRO PARA ADMINISTRADOR.
//     Antes, receivables, payables, fin_settings, cash_movements,
//     recurring_rules e dre_snapshots tinham listRule/viewRule =
//     '@request.auth.id != ""' — ou seja, QUALQUER vendedor logado lia
//     quanto a empresa tem a receber, quanto deve a fornecedor e o regime
//     tributario. Era um vazamento silencioso: as colecoes estavam vazias,
//     mas no primeiro import o dado ficaria visivel para quem nao deve ver.
//     Agora leitura tambem exige role = "admin".
//
// (2) CRIAR OS CAMPOS DE ORIGEM EXTERNA (os "6 campos").
//     Sem eles, cada importacao do Tiny duplicaria todos os titulos: o
//     sistema nao teria como saber que aquele titulo ja veio antes.
//     Sao campos ADITIVOS e OPCIONAIS — nada existente muda.
//
// Nao importa dado nenhum. So prepara a estrutura.
migrate(
  (app) => {
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'

    // ------------------------------------------------------------------
    // (1) fechar leitura do financeiro para administrador
    // ------------------------------------------------------------------
    const FECHAR = [
      'receivables',
      'payables',
      'fin_settings',
      'cash_movements',
      'recurring_rules',
      'dre_snapshots',
      'cash_accounts',
      'expense_categories',
    ]
    for (let i = 0; i < FECHAR.length; i++) {
      try {
        const c = app.findCollectionByNameOrId(FECHAR[i])
        c.listRule = ADMIN
        c.viewRule = ADMIN
        app.save(c)
      } catch (_) {}
    }

    // payment_methods: catalogo de formas de pagamento e taxas. Tambem
    // revela a estrutura de custo, entao fica com admin na leitura.
    try {
      const pm = app.findCollectionByNameOrId('payment_methods')
      pm.listRule = ADMIN
      pm.viewRule = ADMIN
      app.save(pm)
    } catch (_) {}

    // ------------------------------------------------------------------
    // (2) campos de origem externa (Tiny) — aditivos e opcionais
    // ------------------------------------------------------------------
    const addOrigem = function (nomeColecao) {
      let col = null
      try {
        col = app.findCollectionByNameOrId(nomeColecao)
      } catch (_) {
        return
      }

      // id do titulo no Tiny: e a chave que impede duplicar
      if (!col.fields.getByName('tiny_id')) {
        col.fields.add(new TextField({ name: 'tiny_id', max: 40 }))
      }
      // de onde o registro veio: tiny | crm | manual
      if (!col.fields.getByName('origem_dado')) {
        col.fields.add(
          new SelectField({
            name: 'origem_dado',
            maxSelect: 1,
            values: ['tiny', 'crm', 'manual'],
          }),
        )
      }
      // quando foi sincronizado do Tiny pela ultima vez
      if (!col.fields.getByName('tiny_synced_at')) {
        col.fields.add(new DateField({ name: 'tiny_synced_at' }))
      }
      // situacao crua como o Tiny devolve (aberto, recebido, vencido...)
      if (!col.fields.getByName('tiny_situacao')) {
        col.fields.add(new TextField({ name: 'tiny_situacao', max: 60 }))
      }
      // se o registro foi alterado a mao no CRM depois de importado
      if (!col.fields.getByName('editado_no_crm')) {
        col.fields.add(new BoolField({ name: 'editado_no_crm' }))
      }
      // historico de erros de sincronizacao daquele registro
      if (!col.fields.getByName('tiny_erro')) {
        col.fields.add(new TextField({ name: 'tiny_erro', max: 500 }))
      }

      app.save(col)

      // indice unico por tiny_id: garante no BANCO que nao entra duplicado,
      // mesmo se duas sincronizacoes rodarem ao mesmo tempo
      const idx =
        'CREATE UNIQUE INDEX idx_' + nomeColecao + '_tiny ON ' + nomeColecao + ' (tiny_id)'
      col.indexes = (col.indexes || []).filter((i) => i.indexOf('idx_' + nomeColecao + '_tiny') < 0)
      col.indexes.push(idx)
      app.save(col)
    }

    addOrigem('receivables')
    addOrigem('payables')

    // ------------------------------------------------------------------
    // Tabela-ponte: titulo do Tiny <-> pedido do CRM.
    // Existe porque um titulo pode ter varias parcelas (um pedido -> N
    // titulos) e porque o mesmo pedido pode gerar titulo no Tiny E existir
    // no CRM. Sem esta ponte, nao da para conciliar os dois lados.
    // ------------------------------------------------------------------
    let ponte = null
    try {
      ponte = app.findCollectionByNameOrId('finance_links')
    } catch (_) {
      ponte = null
    }
    if (!ponte) {
      app.save(
        new Collection({
          name: 'finance_links',
          type: 'base',
          listRule: ADMIN,
          viewRule: ADMIN,
          createRule: ADMIN,
          updateRule: ADMIN,
          deleteRule: ADMIN,
          fields: [
            {
              name: 'order',
              type: 'relation',
              collectionId: app.findCollectionByNameOrId('orders').id,
              maxSelect: 1,
              cascadeDelete: false,
            },
            {
              name: 'receivable',
              type: 'relation',
              collectionId: app.findCollectionByNameOrId('receivables').id,
              maxSelect: 1,
              cascadeDelete: false,
            },
            {
              name: 'payable',
              type: 'relation',
              collectionId: app.findCollectionByNameOrId('payables').id,
              maxSelect: 1,
              cascadeDelete: false,
            },
            { name: 'tiny_conta_id', type: 'text', max: 40 },
            {
              name: 'tipo',
              type: 'select',
              maxSelect: 1,
              values: ['receber', 'pagar'],
            },
            { name: 'numero_documento', type: 'text', max: 60 },
            { name: 'comentario', type: 'text', max: 2000 },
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
          indexes: ['CREATE UNIQUE INDEX idx_finance_links_tiny ON finance_links (tiny_conta_id)'],
        }),
      )
    }
  },
  (app) => {
    const AUTH = '@request.auth.id != ""'
    // volta as regras de leitura
    const ABRIR = [
      'receivables',
      'payables',
      'fin_settings',
      'cash_movements',
      'recurring_rules',
      'dre_snapshots',
      'cash_accounts',
      'expense_categories',
      'payment_methods',
    ]
    for (let i = 0; i < ABRIR.length; i++) {
      try {
        const c = app.findCollectionByNameOrId(ABRIR[i])
        c.listRule = AUTH
        c.viewRule = AUTH
        app.save(c)
      } catch (_) {}
    }
    // remove campos e a ponte
    const CAMPOS = [
      'tiny_id',
      'origem_dado',
      'tiny_synced_at',
      'tiny_situacao',
      'editado_no_crm',
      'tiny_erro',
    ]
    ;['receivables', 'payables'].forEach((nome) => {
      try {
        const c = app.findCollectionByNameOrId(nome)
        CAMPOS.forEach((f) => {
          try {
            c.fields.removeByName(f)
          } catch (_) {}
        })
        c.indexes = (c.indexes || []).filter((i) => i.indexOf('idx_' + nome + '_tiny') < 0)
        app.save(c)
      } catch (_) {}
    })
    try {
      app.delete(app.findCollectionByNameOrId('finance_links'))
    } catch (_) {}
  },
)
