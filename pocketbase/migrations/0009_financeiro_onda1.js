// Modulo financeiro — Onda 1 (estrutura).
// Cria as 9 colecoes novas VAZIAS e adiciona apenas campos NOVOS e OPCIONAIS nas
// colecoes existentes. Nenhum dado existente e migrado, sobrescrito ou recalculado.
// Contrato: esquema-financeiro-skip-v1.1.json (Financeiro, v1.1).
migrate(
  (app) => {
    const admin = '@request.auth.id != "" && @request.auth.role = "admin"'
    const auth = '@request.auth.id != ""'
    const created = { name: 'created', type: 'autodate', onCreate: true, onUpdate: false }
    const updated = { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true }

    // ---------------- 1. fin_settings (documento unico) ----------------
    app.save(
      new Collection({
        name: 'fin_settings',
        type: 'base',
        listRule: auth,
        viewRule: auth,
        createRule: admin,
        updateRule: admin,
        deleteRule: null,
        fields: [
          {
            name: 'regime_tributario',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['simples_nacional', 'mei', 'lucro_presumido', 'lucro_real'],
          },
          { name: 'imposto_pct', type: 'number', min: 0, max: 100, required: true },
          {
            name: 'imposto_dia_vencimento',
            type: 'number',
            min: 1,
            max: 28,
            onlyInt: true,
            required: true,
          },
          { name: 'comissao_pct', type: 'number', min: 0, max: 100 },
          {
            name: 'comissao_base',
            type: 'select',
            maxSelect: 1,
            values: ['receita_bruta', 'receita_liquida_vendas'],
          },
          { name: 'caixa_minimo', type: 'number', min: 0, required: true },
          {
            name: 'metodo_custo',
            type: 'select',
            maxSelect: 1,
            values: ['ultimo_custo', 'custo_medio'],
          },
          {
            name: 'dia_fechamento',
            type: 'number',
            min: 1,
            max: 28,
            onlyInt: true,
            required: true,
          },
          { name: 'versao', type: 'number', min: 1, onlyInt: true, required: true },
          { name: 'vigente_desde', type: 'date', required: true },
          { name: 'atualizado_por', type: 'text', max: 200, required: true },
          { name: 'atualizado_em', type: 'date', required: true },
          created,
          updated,
        ],
      }),
    )

    // ---------------- 2. payment_methods ----------------
    app.save(
      new Collection({
        name: 'payment_methods',
        type: 'base',
        listRule: auth,
        viewRule: auth,
        createRule: admin,
        updateRule: admin,
        deleteRule: admin,
        fields: [
          { name: 'nome', type: 'text', max: 120, required: true },
          {
            name: 'tipo',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['dinheiro', 'pix', 'debito', 'credito', 'boleto', 'crediario'],
          },
          { name: 'adquirente', type: 'text', max: 80 },
          { name: 'taxa_pct', type: 'number', min: 0, max: 100, required: true },
          { name: 'taxa_por_parcelas', type: 'json', maxSize: 20000 },
          { name: 'prazo_dias', type: 'number', min: 0, onlyInt: true, required: true },
          {
            name: 'prazo_tipo',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['dias_corridos', 'mesmo_dia_mes'],
          },
          { name: 'intervalo_dias', type: 'number', min: 0, onlyInt: true, required: true },
          {
            name: 'liquidacao',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['unica', 'parcela_a_parcela'],
          },
          { name: 'parcelas_max', type: 'number', min: 1, onlyInt: true, required: true },
          { name: 'antecipa_recebivel', type: 'bool' },
          { name: 'taxa_antecipacao_pct', type: 'number', min: 0, max: 100 },
          { name: 'vigencia_inicio', type: 'date', required: true },
          { name: 'vigencia_fim', type: 'date' },
          { name: 'ativo', type: 'bool' },
          created,
          updated,
        ],
      }),
    )

    // indices das colecoes que apontam para outras (criadas acima)
    const pm = app.findCollectionByNameOrId('payment_methods')
    pm.indexes = [
      'CREATE INDEX idx_payment_methods_ativo ON payment_methods (ativo)',
      'CREATE INDEX idx_payment_methods_vigencia ON payment_methods (vigencia_inicio)',
    ]
    app.save(pm)

    // ---------------- 3. expense_categories ----------------
    app.save(
      new Collection({
        name: 'expense_categories',
        type: 'base',
        listRule: auth,
        viewRule: auth,
        createRule: admin,
        updateRule: admin,
        deleteRule: admin,
        fields: [
          { name: 'codigo', type: 'text', max: 20, required: true },
          { name: 'nome', type: 'text', max: 120, required: true },
          {
            name: 'grupo_dre',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: [
              'receita',
              'deducao',
              'custo_variavel',
              'despesa_fixa',
              'despesa_financeira',
              'investimento',
              'distribuicao',
            ],
          },
          { name: 'ordem_dre', type: 'number', min: 0, onlyInt: true, required: true },
          { name: 'ativo', type: 'bool' },
          created,
          updated,
        ],
      }),
    )

    // ---------------- 4. cash_accounts ----------------
    app.save(
      new Collection({
        name: 'cash_accounts',
        type: 'base',
        listRule: auth,
        viewRule: auth,
        createRule: admin,
        updateRule: admin,
        deleteRule: admin,
        fields: [
          { name: 'nome', type: 'text', max: 120, required: true },
          {
            name: 'tipo',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['caixa_loja', 'banco', 'adquirente', 'cofre'],
          },
          { name: 'saldo_inicial', type: 'number', required: true },
          { name: 'data_saldo_inicial', type: 'date', required: true },
          { name: 'ativo', type: 'bool' },
          created,
          updated,
        ],
      }),
    )

    // ---------------- 5. receivables ----------------
    app.save(
      new Collection({
        name: 'receivables',
        type: 'base',
        listRule: auth,
        viewRule: auth,
        createRule: admin,
        updateRule: admin,
        deleteRule: admin,
        fields: [
          {
            name: 'order_id',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('orders').id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          {
            name: 'contact_id',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('contacts').id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          { name: 'cliente_nome', type: 'text', max: 200, required: true },
          {
            name: 'segmento',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['varejo', 'atacado', 'outro'],
          },
          { name: 'parcela', type: 'number', min: 1, onlyInt: true, required: true },
          { name: 'total_parcelas', type: 'number', min: 1, onlyInt: true, required: true },
          { name: 'valor', type: 'number', min: 0.01, required: true },
          { name: 'taxa_valor', type: 'number', min: 0, required: true },
          { name: 'vencimento', type: 'date', required: true },
          {
            name: 'status',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['previsto', 'recebido', 'parcial', 'atrasado', 'cancelado'],
          },
          { name: 'data_recebimento', type: 'date' },
          { name: 'valor_recebido', type: 'number', min: 0 },
          {
            name: 'conta_id',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('cash_accounts').id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          {
            name: 'origem',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['pedido', 'legado', 'manual'],
          },
          { name: 'justificativa', type: 'text', max: 2000 },
          { name: 'baixa_por', type: 'text', max: 200 },
          { name: 'baixa_em', type: 'date' },
          { name: 'observacao', type: 'text', max: 2000 },
          created,
          updated,
        ],
      }),
    )

    // ---------------- 6. recurring_rules ----------------
    app.save(
      new Collection({
        name: 'recurring_rules',
        type: 'base',
        listRule: auth,
        viewRule: auth,
        createRule: admin,
        updateRule: admin,
        deleteRule: admin,
        fields: [
          { name: 'descricao', type: 'text', max: 300, required: true },
          {
            name: 'categoria_id',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('expense_categories').id,
            maxSelect: 1,
            required: true,
            cascadeDelete: false,
          },
          { name: 'fornecedor_nome', type: 'text', max: 200 },
          { name: 'valor', type: 'number', min: 0.01, required: true },
          {
            name: 'dia_vencimento',
            type: 'number',
            min: 1,
            max: 28,
            onlyInt: true,
            required: true,
          },
          {
            name: 'frequencia',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['mensal', 'semanal', 'anual'],
          },
          { name: 'inicio', type: 'date', required: true },
          { name: 'fim', type: 'date' },
          { name: 'gerar_automatico', type: 'bool' },
          { name: 'ativo', type: 'bool' },
          created,
          updated,
        ],
      }),
    )

    // ---------------- 7. payables ----------------
    app.save(
      new Collection({
        name: 'payables',
        type: 'base',
        listRule: auth,
        viewRule: auth,
        createRule: admin,
        updateRule: admin,
        deleteRule: admin,
        fields: [
          { name: 'fornecedor_nome', type: 'text', max: 200, required: true },
          {
            name: 'contact_id',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('contacts').id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          { name: 'descricao', type: 'text', max: 300, required: true },
          {
            name: 'categoria_id',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('expense_categories').id,
            maxSelect: 1,
            required: true,
            cascadeDelete: false,
          },
          {
            name: 'centro_custo',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['loja', 'atacado', 'varejo', 'administrativo', 'marketing', 'nao_atribuido'],
          },
          { name: 'valor', type: 'number', min: 0.01, required: true },
          {
            name: 'competencia',
            type: 'text',
            max: 7,
            required: true,
            pattern: '^[0-9]{4}-[0-9]{2}$',
          },
          { name: 'vencimento', type: 'date', required: true },
          {
            name: 'status',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['aberto', 'pago', 'atrasado', 'cancelado'],
          },
          { name: 'data_pagamento', type: 'date' },
          { name: 'valor_pago', type: 'number', min: 0 },
          {
            name: 'recorrente_id',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('recurring_rules').id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          {
            name: 'conta_id',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('cash_accounts').id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          { name: 'aprovado_por', type: 'text', max: 200 },
          { name: 'anexo_url', type: 'text', max: 500 },
          { name: 'observacao', type: 'text', max: 2000 },
          created,
          updated,
        ],
      }),
    )

    // ---------------- 8. cash_movements ----------------
    app.save(
      new Collection({
        name: 'cash_movements',
        type: 'base',
        listRule: auth,
        viewRule: auth,
        createRule: admin,
        updateRule: admin,
        deleteRule: admin,
        fields: [
          {
            name: 'conta_id',
            type: 'relation',
            collectionId: app.findCollectionByNameOrId('cash_accounts').id,
            maxSelect: 1,
            required: true,
            cascadeDelete: false,
          },
          { name: 'data', type: 'date', required: true },
          {
            name: 'tipo',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['entrada', 'saida', 'transferencia'],
          },
          { name: 'valor', type: 'number', min: 0.01, required: true },
          {
            name: 'origem',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['receivable', 'payable', 'manual', 'transferencia', 'estorno'],
          },
          { name: 'origem_id', type: 'text', max: 60 },
          { name: 'conciliado', type: 'bool' },
          { name: 'observacao', type: 'text', max: 2000 },
          created,
          updated,
        ],
      }),
    )

    // ---------------- 9. dre_snapshots ----------------
    app.save(
      new Collection({
        name: 'dre_snapshots',
        type: 'base',
        listRule: auth,
        viewRule: auth,
        createRule: admin,
        updateRule: admin,
        deleteRule: admin,
        fields: [
          {
            name: 'competencia',
            type: 'text',
            max: 7,
            required: true,
            pattern: '^[0-9]{4}-[0-9]{2}$',
          },
          {
            name: 'status',
            type: 'select',
            maxSelect: 1,
            required: true,
            values: ['rascunho', 'fechado'],
          },
          { name: 'linhas', type: 'json', maxSize: 200000 },
          { name: 'receita_bruta', type: 'number', required: true },
          { name: 'receita_liquida', type: 'number', required: true },
          { name: 'margem_contrib', type: 'number', required: true },
          { name: 'margem_contrib_pct', type: 'number', required: true },
          { name: 'resultado', type: 'number', required: true },
          { name: 'margem_liquida_pct', type: 'number', required: true },
          { name: 'ponto_equilibrio', type: 'number', required: true },
          { name: 'pendencia_custo', type: 'number', min: 0, onlyInt: true },
          { name: 'pendencia_pagamento', type: 'number', min: 0, onlyInt: true },
          { name: 'alertas', type: 'json', maxSize: 20000 },
          { name: 'fechado_em', type: 'date' },
          { name: 'fechado_por', type: 'text', max: 200 },
          { name: 'ajustes', type: 'json', maxSize: 50000 },
          created,
          updated,
        ],
      }),
    )

    // ================= CAMPOS NOVOS em colecoes existentes =================

    const orders = app.findCollectionByNameOrId('orders')
    if (!orders.fields.getByName('forma_pagamento_id')) {
      orders.fields.add(
        new RelationField({
          name: 'forma_pagamento_id',
          collectionId: app.findCollectionByNameOrId('payment_methods').id,
          maxSelect: 1,
          cascadeDelete: false,
        }),
      )
    }
    if (!orders.fields.getByName('parcelas')) {
      orders.fields.add(new NumberField({ name: 'parcelas', min: 1, onlyInt: true }))
    }
    if (!orders.fields.getByName('valor_taxa')) {
      orders.fields.add(new NumberField({ name: 'valor_taxa', min: 0 }))
    }
    if (!orders.fields.getByName('imposto_pct_aplicado')) {
      orders.fields.add(new NumberField({ name: 'imposto_pct_aplicado', min: 0, max: 100 }))
    }
    if (!orders.fields.getByName('status_financeiro')) {
      orders.fields.add(
        new SelectField({
          name: 'status_financeiro',
          maxSelect: 1,
          values: ['pendente', 'gerado', 'cancelado'],
        }),
      )
    }
    if (!orders.fields.getByName('cmv_total')) {
      orders.fields.add(new NumberField({ name: 'cmv_total', min: 0 }))
    }
    if (!orders.fields.getByName('segmento')) {
      orders.fields.add(
        new SelectField({ name: 'segmento', maxSelect: 1, values: ['varejo', 'atacado', 'outro'] }),
      )
    }
    app.save(orders)

    // deals: data de fechamento. Criada aqui porque o JARVIS precisa medir
    // conversao por periodo e deals nao tinha closed_at (so created/updated).
    const deals = app.findCollectionByNameOrId('deals')
    if (!deals.fields.getByName('closed_at')) {
      deals.fields.add(new DateField({ name: 'closed_at' }))
    }
    app.save(deals)

    const items = app.findCollectionByNameOrId('order_items')
    if (!items.fields.getByName('custo_unitario_venda')) {
      items.fields.add(new NumberField({ name: 'custo_unitario_venda', min: 0 }))
    }
    if (!items.fields.getByName('custo_total')) {
      items.fields.add(new NumberField({ name: 'custo_total', min: 0 }))
    }
    if (!items.fields.getByName('custo_origem')) {
      items.fields.add(
        new SelectField({
          name: 'custo_origem',
          maxSelect: 1,
          values: ['products_cost', 'manual'],
        }),
      )
    }
    app.save(items)

    const products = app.findCollectionByNameOrId('products')
    if (!products.fields.getByName('custo_atualizado_em')) {
      products.fields.add(new DateField({ name: 'custo_atualizado_em' }))
    }
    app.save(products)

    const goals = app.findCollectionByNameOrId('goals')
    if (!goals.fields.getByName('tipo_meta')) {
      goals.fields.add(
        new SelectField({
          name: 'tipo_meta',
          maxSelect: 1,
          values: ['receita', 'margem_contrib', 'resultado', 'caixa'],
        }),
      )
    }
    if (!goals.fields.getByName('linha_dre')) {
      goals.fields.add(new TextField({ name: 'linha_dre', max: 60 }))
    }
    if (!goals.fields.getByName('segmento')) {
      goals.fields.add(
        new SelectField({ name: 'segmento', maxSelect: 1, values: ['varejo', 'atacado', 'total'] }),
      )
    }
    app.save(goals)

    const contacts = app.findCollectionByNameOrId('contacts')
    if (!contacts.fields.getByName('tipo')) {
      contacts.fields.add(
        new SelectField({ name: 'tipo', maxSelect: 1, values: ['cliente', 'fornecedor', 'ambos'] }),
      )
    }
    app.save(contacts)

    const after = app.findCollectionByNameOrId('after_sales')
    if (!after.fields.getByName('valor_estorno')) {
      after.fields.add(new NumberField({ name: 'valor_estorno', min: 0 }))
    }
    if (!after.fields.getByName('custo_estorno')) {
      after.fields.add(new NumberField({ name: 'custo_estorno', min: 0 }))
    }
    if (!after.fields.getByName('afeta_recebivel')) {
      after.fields.add(new BoolField({ name: 'afeta_recebivel' }))
    }
    app.save(after)
  },
  (app) => {
    const dropFields = (col, names) => {
      try {
        const c = app.findCollectionByNameOrId(col)
        names.forEach((n) => {
          try {
            c.fields.removeByName(n)
          } catch (_) {}
        })
        app.save(c)
      } catch (_) {}
    }
    dropFields('orders', [
      'forma_pagamento_id',
      'parcelas',
      'valor_taxa',
      'imposto_pct_aplicado',
      'status_financeiro',
      'cmv_total',
      'segmento',
    ])
    dropFields('order_items', ['custo_unitario_venda', 'custo_total', 'custo_origem'])
    dropFields('products', ['custo_atualizado_em'])
    dropFields('deals', ['closed_at'])
    dropFields('goals', ['tipo_meta', 'linha_dre', 'segmento'])
    dropFields('contacts', ['tipo'])
    dropFields('after_sales', ['valor_estorno', 'custo_estorno', 'afeta_recebivel'])

    ;[
      'dre_snapshots',
      'cash_movements',
      'payables',
      'recurring_rules',
      'receivables',
      'cash_accounts',
      'expense_categories',
      'payment_methods',
      'fin_settings',
    ].forEach((n) => {
      try {
        app.delete(app.findCollectionByNameOrId(n))
      } catch (_) {}
    })
  },
)
