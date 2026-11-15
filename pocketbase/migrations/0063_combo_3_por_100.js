migrate(
  (app) => {
    // 1) CAMPO `combo_grupo` em products: marca a que combo a peça pertence.
    //    Marcado no PRODUTO (e não na campanha) porque o preço combinado tem de
    //    sobreviver ao fim da campanha: se o desconto morasse no banner, alguém
    //    tiraria o banner e a loja passaria a cobrar cheio de uma oferta que
    //    anunciou. Grupo vazio = preço de tabela.
    const col = app.findCollectionByNameOrId('products')
    if (!col.fields.getByName('combo_grupo')) {
      col.fields.add(new TextField({ name: 'combo_grupo', max: 40 }))
      app.save(col)
    }

    // 2) SEED idempotente: camiseta fio 40.1 e short tactel entram no combo
    //    "3 por R$ 100". Filtro por nome porque é o que o Tiny entrega; são as
    //    duas únicas linhas que o dono citou na oferta.
    const aplicar = (filtro) => {
      let lista = []
      try {
        lista = app.findRecordsByFilter('products', filtro, '', 500, 0)
      } catch (err) {
        lista = []
      }
      for (let i = 0; i < lista.length; i++) {
        if (lista[i].getString('combo_grupo') !== 'c3_100') {
          lista[i].set('combo_grupo', 'c3_100')
          app.save(lista[i])
        }
      }
      return lista.length
    }
    aplicar("name ~ '40.1'")
    aplicar("name ~ 'Tactel'")
  },
  (app) => {
    // reverte o seed antes de remover o campo
    const limpar = (filtro) => {
      let lista = []
      try {
        lista = app.findRecordsByFilter('products', filtro, '', 500, 0)
      } catch (err) {
        lista = []
      }
      for (let i = 0; i < lista.length; i++) {
        lista[i].set('combo_grupo', '')
        app.save(lista[i])
      }
    }
    limpar("combo_grupo = 'c3_100'")

    const col = app.findCollectionByNameOrId('products')
    if (col.fields.getByName('combo_grupo')) {
      col.fields.removeByName('combo_grupo')
      app.save(col)
    }
  },
)
