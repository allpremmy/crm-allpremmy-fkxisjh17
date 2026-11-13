// Plano de contas do modulo financeiro (expense_categories).
// Semeado por migracao porque roda com privilegio de sistema: a regra de
// criacao da colecao exige role admin, e a carga inicial nao deve depender
// de qual usuario esta logado.
// Idempotente: se o codigo ja existir, nao duplica.
migrate(
  (app) => {
    const PLANO = [
      { codigo: '1.01', nome: 'Venda varejo', grupo_dre: 'receita', ordem_dre: 10 },
      { codigo: '1.02', nome: 'Venda atacado', grupo_dre: 'receita', ordem_dre: 11 },
      { codigo: '1.99', nome: 'Devolucao e cancelamento', grupo_dre: 'deducao', ordem_dre: 20 },
      { codigo: '2.01', nome: 'Imposto sobre faturamento', grupo_dre: 'deducao', ordem_dre: 21 },
      { codigo: '2.02', nome: 'Taxa de cartao e adquirente', grupo_dre: 'deducao', ordem_dre: 22 },
      {
        codigo: '3.01',
        nome: 'CMV — mercadoria vendida',
        grupo_dre: 'custo_variavel',
        ordem_dre: 30,
      },
      { codigo: '3.02', nome: 'Frete de venda', grupo_dre: 'custo_variavel', ordem_dre: 31 },
      { codigo: '3.03', nome: 'Comissao de vendedor', grupo_dre: 'custo_variavel', ordem_dre: 32 },
      { codigo: '4.01', nome: 'Aluguel e condominio', grupo_dre: 'despesa_fixa', ordem_dre: 40 },
      { codigo: '4.02', nome: 'Folha e encargos', grupo_dre: 'despesa_fixa', ordem_dre: 41 },
      { codigo: '4.03', nome: 'Pro-labore', grupo_dre: 'despesa_fixa', ordem_dre: 42 },
      {
        codigo: '4.04',
        nome: 'Energia, agua e internet',
        grupo_dre: 'despesa_fixa',
        ordem_dre: 43,
      },
      { codigo: '4.05', nome: 'Contabilidade', grupo_dre: 'despesa_fixa', ordem_dre: 44 },
      { codigo: '4.06', nome: 'Software e sistema', grupo_dre: 'despesa_fixa', ordem_dre: 45 },
      { codigo: '4.07', nome: 'Marketing e midia paga', grupo_dre: 'despesa_fixa', ordem_dre: 46 },
      { codigo: '4.08', nome: 'Manutencao e limpeza', grupo_dre: 'despesa_fixa', ordem_dre: 47 },
      { codigo: '4.09', nome: 'Outras despesas fixas', grupo_dre: 'despesa_fixa', ordem_dre: 48 },
      { codigo: '5.01', nome: 'Tarifas bancarias', grupo_dre: 'despesa_financeira', ordem_dre: 50 },
      { codigo: '5.02', nome: 'Juros e multa', grupo_dre: 'despesa_financeira', ordem_dre: 51 },
      { codigo: '5.03', nome: 'IOF e antecipacao', grupo_dre: 'despesa_financeira', ordem_dre: 52 },
      { codigo: '6.01', nome: 'Compra de equipamento', grupo_dre: 'investimento', ordem_dre: 60 },
      { codigo: '7.01', nome: 'Retirada de lucro', grupo_dre: 'distribuicao', ordem_dre: 70 },
    ]

    const col = app.findCollectionByNameOrId('expense_categories')

    for (let i = 0; i < PLANO.length; i++) {
      const p = PLANO[i]
      let existe = null
      try {
        existe = app.findFirstRecordByData('expense_categories', 'codigo', p.codigo)
      } catch (_) {
        existe = null
      }
      if (existe) continue
      const rec = new Record(col)
      rec.set('codigo', p.codigo)
      rec.set('nome', p.nome)
      rec.set('grupo_dre', p.grupo_dre)
      rec.set('ordem_dre', p.ordem_dre)
      rec.set('ativo', true)
      app.save(rec)
    }

    // indice que faltou na 0009: codigo do plano de contas e unico
    try {
      const c = app.findCollectionByNameOrId('expense_categories')
      const idx = c.indexes || []
      if (
        idx.indexOf(
          'CREATE UNIQUE INDEX idx_expense_categories_codigo ON expense_categories (codigo)',
        ) < 0
      ) {
        c.indexes = idx.concat([
          'CREATE UNIQUE INDEX idx_expense_categories_codigo ON expense_categories (codigo)',
        ])
        app.save(c)
      }
    } catch (_) {}
  },
  (app) => {
    // rollback: apaga apenas as categorias do plano padrao
    const codigos = [
      '1.01',
      '1.02',
      '1.99',
      '2.01',
      '2.02',
      '3.01',
      '3.02',
      '3.03',
      '4.01',
      '4.02',
      '4.03',
      '4.04',
      '4.05',
      '4.06',
      '4.07',
      '4.08',
      '4.09',
      '5.01',
      '5.02',
      '5.03',
      '6.01',
      '7.01',
    ]
    for (let i = 0; i < codigos.length; i++) {
      try {
        const rec = app.findFirstRecordByData('expense_categories', 'codigo', codigos[i])
        if (rec) app.delete(rec)
      } catch (_) {}
    }
    try {
      const c = app.findCollectionByNameOrId('expense_categories')
      c.indexes = (c.indexes || []).filter((x) => x.indexOf('idx_expense_categories_codigo') < 0)
      app.save(c)
    } catch (_) {}
  },
)
