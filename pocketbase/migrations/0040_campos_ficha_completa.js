// 0040 — Campos que faltavam para importar TUDO do Tiny.
//
// POR QUE (dono, 24/11/2026): "as descrições do ERP tiny você não está
// importando atenção importe as descrições! busque o caminho correto para
// importar corretamente todos os dados cadastrados no ERP!"
//
// Ele está certo: eu importava só nome, preço e estoque da listagem. A ficha do
// Tiny tem descrição, descrição complementar, SEO, até 4 anexos, custo, peso e
// medidas — e nada disso chegava no banco.
//
// O CAMPO MAIS CRÍTICO AQUI É `peso`/`altura`/`largura`/`comprimento`:
// sem eles a cotação de frete usa 0,3 kg padrão e o valor sai errado — caro
// para o cliente ou prejuízo para a loja.
migrate(
  (app) => {
    const c = app.findCollectionByNameOrId('products')

    const adicionar = function (campo) {
      try {
        if (!c.fields.getByName(campo.name)) c.fields.add(campo)
      } catch (err) {
        app.logger().warn('0040 campo', campo.name, 'err', String(err).slice(0, 120))
      }
    }

    // conteúdo
    adicionar(new TextField({ name: 'seo_title', max: 200 }))
    adicionar(new TextField({ name: 'seo_description', max: 400 }))
    adicionar(new TextField({ name: 'descricao_complementar', max: 8000 }))
    adicionar(new TextField({ name: 'garantia', max: 200 }))
    adicionar(new TextField({ name: 'marca', max: 100 }))
    adicionar(new TextField({ name: 'ncm', max: 20 }))

    // fotos: até 4 por SKU (o dono confirmou "cada sku tem até 4 fotos")
    adicionar(new JSONField({ name: 'galeria', maxSize: 400000 }))
    adicionar(new NumberField({ name: 'qtd_fotos', onlyInt: true }))

    // frete: peso e medidas da ficha do Tiny
    adicionar(new NumberField({ name: 'peso' }))
    adicionar(new NumberField({ name: 'altura' }))
    adicionar(new NumberField({ name: 'largura' }))
    adicionar(new NumberField({ name: 'comprimento' }))

    // controle: quando este produto foi sincronizado pela última vez
    adicionar(new DateField({ name: 'sync_em' }))

    app.save(c)
    app.logger().info('0040 campos de ficha completa', 'ok', 'true')
  },
  (app) => {
    // nao remove: contem dado importado do ERP
  },
)
