// 0041 — Modelo produto pai + variacoes (produtos agrupados do Tiny).
//
// PROBLEMA QUE RESOLVE (medido por Thanos em 20/11/2026):
// Hoje cada SKU entra solto e a grade e' extraida do NOME ("X - 42").
// Mas a conta usa QUATRO chaves de grade diferentes:
//   Cor (263) · Tamanho abc (214) · Tamanho 123 (90) · Idade (26)
// O extrator atual le "CAMISETA MENINO - 2" como TAMANHO 2, quando e' IDADE 2.
// Em produto infantil isso vira um erro de vitrine: cliente compra achando
// que e' tamanho de adulto.
//
// A API v3 do Tiny TEM a estrutura certa:
//   GET /produtos/{id}  ->  variacoes[] com id, sku, precos, estoque e
//                           grade[] = [{chave, valor}]
//   tipoVariacao: P (pai) | V (filho) | N (simples)
//   Estoque e' SEMPRE da variacao (o pai vem com 0).
//
// O QUE ESTA MIGRACAO FAZ — e o que NAO faz:
//   + acrescenta campos de vinculo pai/filho e de grade estruturada
//   + cria indice para buscar os filhos de um pai
//   NAO apaga nenhum dos 3.417 registros: tiny_id continua intacto em todos
//   NAO preenche nada ainda: quem preenche e' a importacao, e ela roda em
//     LOTES de 20 modelos primeiro (decisao do dono em 20/11)
migrate(
  (app) => {
    try {
      const c = app.findCollectionByNameOrId('products')

      // ---- vinculo pai/filho ----
      const textos = [
        { n: 'parent_tiny_id', max: 30 }, // id do pai no Tiny
        { n: 'parent_sku', max: 60 }, // sku do pai
        { n: 'grade_chave', max: 40 }, // "Cor" | "Tamanho abc" | "Tamanho 123" | "Idade"
        { n: 'grade_valor', max: 60 }, // o valor NAQUELA chave (ex.: "M", "2", "AZUL")
        { n: 'grade_json', max: 2000 }, // JSON com todas as chaves: {"Cor":"AZUL","Tamanho abc":"M"}
        { n: 'tiny_variacao_id', max: 30 }, // id da variacao no Tiny
      ]
      for (let i = 0; i < textos.length; i++) {
        const t = textos[i]
        if (c.fields.getByName(t.n)) continue
        c.fields.add(new TextField({ name: t.n, max: t.max }))
      }

      // ---- flags e contagens ----
      if (!c.fields.getByName('is_modelo')) {
        // true = este registro e' o PAI (o modelo que a vitrine mostra)
        c.fields.add(new BoolField({ name: 'is_modelo' }))
      }
      if (!c.fields.getByName('qtd_variacoes')) {
        c.fields.add(new NumberField({ name: 'qtd_variacoes', min: 0 }))
      }
      if (!c.fields.getByName('estoque_variacoes')) {
        // soma do estoque dos filhos, para o card do modelo
        c.fields.add(new NumberField({ name: 'estoque_variacoes', min: 0 }))
      }

      // ---- tipo de variacao como o Tiny classifica ----
      if (!c.fields.getByName('tipo_variacao')) {
        c.fields.add(
          new SelectField({
            name: 'tipo_variacao',
            maxSelect: 1,
            values: ['P', 'V', 'N'],
          }),
        )
      }

      app.save(c)

      // indice: achar os filhos de um pai e' a consulta mais frequente
      const idx = c.indexes || []
      const juntos = idx.join('|')
      const novos = []
      if (juntos.indexOf('idx_products_parent') < 0) {
        novos.push('CREATE INDEX idx_products_parent ON products (parent_tiny_id)')
      }
      if (juntos.indexOf('idx_products_modelo') < 0) {
        novos.push('CREATE INDEX idx_products_modelo ON products (is_modelo)')
      }
      if (novos.length) {
        c.indexes = idx.concat(novos)
        app.save(c)
      }

      try {
        app.logger().info('0041 modelo pai+variacoes', 'ok', 'true')
      } catch (_) {}
    } catch (err) {
      app.logger().error('0041 falhou', 'err', String(err).slice(0, 300))
      throw err
    }
  },
  (app) => {
    try {
      const c = app.findCollectionByNameOrId('products')
      ;[
        'parent_tiny_id',
        'parent_sku',
        'grade_chave',
        'grade_valor',
        'grade_json',
        'tiny_variacao_id',
        'is_modelo',
        'qtd_variacoes',
        'estoque_variacoes',
        'tipo_variacao',
      ].forEach(function (n) {
        try {
          c.fields.removeByName(n)
        } catch (_) {}
      })
      app.save(c)
    } catch (_) {}
  },
)
