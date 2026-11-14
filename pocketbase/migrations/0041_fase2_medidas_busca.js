// 0041 — Fase 2: guia de medidas e busca inteligente (14/11/2026).
//
// O dossiê do segmento apontou o problema nº 1 de devolução em moda: tamanho
// (45% das devoluções, Narvar). A causa aqui é que a tabela do site mede a
// PEÇA DEITADA e o cliente compara com o próprio corpo. A solução é mostrar
// as duas coisas e ensinar a medir uma camiseta que já veste bem.
//
// Esta migração cria:
//   - size_guides      : tabela de medidas por categoria (P/M/G/GG/G1..G3)
//   - search_terms     : sinônimos para busca por ocasião ("casamento", "praia")
//   - products.tags    : etiquetas soltas (ocasião, tecido, modelagem)
migrate(
  (app) => {
    // ---------------- guia de medidas ----------------
    const guia = new Collection({
      name: 'size_guides',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
    })
    guia.fields.add(new TextField({ name: 'categoria', required: true, max: 30 }))
    guia.fields.add(new TextField({ name: 'tamanho', required: true, max: 10 }))
    // medidas da PEÇA deitada (é o que a etiqueta/fornecedor informa)
    guia.fields.add(new NumberField({ name: 'torax_cm', min: 0 }))
    guia.fields.add(new NumberField({ name: 'comprimento_cm', min: 0 }))
    guia.fields.add(new NumberField({ name: 'manga_cm', min: 0 }))
    guia.fields.add(new NumberField({ name: 'cintura_cm', min: 0 }))
    guia.fields.add(new NumberField({ name: 'quadril_cm', min: 0 }))
    // faixa de corpo que veste (o que o cliente entende)
    guia.fields.add(new NumberField({ name: 'corpo_peito_min', min: 0 }))
    guia.fields.add(new NumberField({ name: 'corpo_peito_max', min: 0 }))
    guia.fields.add(new NumberField({ name: 'corpo_cintura_min', min: 0 }))
    guia.fields.add(new NumberField({ name: 'corpo_cintura_max', min: 0 }))
    guia.fields.add(new NumberField({ name: 'altura_min', min: 0 }))
    guia.fields.add(new NumberField({ name: 'altura_max', min: 0 }))
    guia.fields.add(new TextField({ name: 'observacao', max: 300 }))
    guia.fields.add(new NumberField({ name: 'ordem', min: 0 }))
    app.save(guia)

    // tabela base de camiseta (referência de mercado, marcada para conferência)
    const seed = function (cat, tam, torax, comp, manga, ordem) {
      try {
        app.findFirstRecordByFilter('size_guides', 'categoria = {:c} && tamanho = {:t}', {
          c: cat,
          t: tam,
        })
        return
      } catch (_) {}
      const r = new Record(guia)
      r.set('categoria', cat)
      r.set('tamanho', tam)
      r.set('torax_cm', torax)
      r.set('comprimento_cm', comp)
      if (manga > 0) r.set('manga_cm', manga)
      // corpo: a peça deitada mede metade do corpo, com folga de 2-4 cm
      r.set('corpo_peito_min', torax * 2 - 6)
      r.set('corpo_peito_max', torax * 2 + 4)
      r.set('ordem', ordem)
      r.set('observacao', 'Tabela de referência — confirmar com a peça real')
      app.save(r)
    }
    seed('camiseta', 'PP', 46, 66, 18, 1)
    seed('camiseta', 'P', 48, 68, 19, 2)
    seed('camiseta', 'M', 51, 70, 20, 3)
    seed('camiseta', 'G', 54, 72, 21, 4)
    seed('camiseta', 'GG', 57, 74, 22, 5)
    seed('camiseta', 'G1', 60, 76, 23, 6)
    seed('camiseta', 'G2', 63, 78, 24, 7)
    seed('camiseta', 'G3', 66, 80, 25, 8)

    // ---------------- sinônimos de busca ----------------
    const termo = new Collection({
      name: 'search_terms',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      updateRule: '@request.auth.id != "" && @request.auth.role = "admin"',
      deleteRule: '@request.auth.id != "" && @request.auth.role = "admin"',
    })
    termo.fields.add(new TextField({ name: 'termo', required: true, max: 60 }))
    termo.fields.add(new TextField({ name: 'categorias', max: 200 }))
    termo.fields.add(new TextField({ name: 'palavras', max: 400 }))
    termo.fields.add(new BoolField({ name: 'ativo' }))
    app.save(termo)

    const seedTermo = function (t, cats, palavras) {
      try {
        app.findFirstRecordByFilter('search_terms', 'termo = {:t}', { t: t })
        return
      } catch (_) {}
      const r = new Record(termo)
      r.set('termo', t)
      r.set('categorias', cats)
      r.set('palavras', palavras)
      r.set('ativo', true)
      app.save(r)
    }
    // busca por OCASIÃO (o cliente não procura "camiseta", procura "para casamento")
    seedTermo('casamento', 'camisa,calca,terno', 'social,fino,Oxford,alfaiataria,blazer')
    seedTermo('festa', 'camisa,camiseta,calca', 'social,estampa,slim,noite')
    seedTermo('trabalho', 'camisa,calca,camiseta', 'social,Oxford,polo,slim')
    seedTermo('praia', 'bermuda,regata,camiseta', 'short,sunga,tactel,verao')
    seedTermo('academia', 'camiseta,bermuda,regata', 'dry,fit,tactel,elastano')
    seedTermo('igreja', 'camisa,calca', 'social,Oxford,manga,longa')
    seedTermo('dia a dia', 'camiseta,bermuda,calca', 'basica,algodao,polo')
    seedTermo('presente', 'perfume', 'arabe,importado,feminino,masculino')
    seedTermo('perfume forte', 'perfume', 'arabe,oud,ambar,intenso')
    seedTermo('perfume fresco', 'perfume', 'citrico,aquatico,leve,verao')
    seedTermo('calor', 'camiseta,bermuda,regata', 'linho,tactel,leve,algodao')
    seedTermo('frio', 'sueter,jaqueta,calca', 'moletom,la,moletom,jaqueta')

    // ---------------- etiquetas no produto ----------------
    const prod = app.findCollectionByNameOrId('products')
    if (!prod.fields.getByName('tags')) {
      prod.fields.add(new TextField({ name: 'tags', max: 200 }))
    }
    if (!prod.fields.getByName('busca_texto')) {
      // texto normalizado usado pela busca (nome + categoria + tags + cor)
      prod.fields.add(new TextField({ name: 'busca_texto', max: 300 }))
    }
    app.save(prod)
    prod.indexes = prod.indexes.concat([
      'CREATE INDEX idx_products_busca ON products (busca_texto)',
    ])
    app.save(prod)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('size_guides'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('search_terms'))
    } catch (_) {}
    try {
      const prod = app.findCollectionByNameOrId('products')
      ;['tags', 'busca_texto'].forEach(function (n) {
        try {
          prod.fields.removeByName(n)
        } catch (_) {}
      })
      app.save(prod)
    } catch (_) {}
  },
)
