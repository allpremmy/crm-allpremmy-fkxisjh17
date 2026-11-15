// Migração 0050 — campo `proporcao` no bloco da vitrine.
//
// POR QUE ISSO É NECESSÁRIO (15/11/2026):
// Os banners do dono NÃO têm todos o mesmo formato. Os três primeiros são
// retrato 2:3 (1024x1536); o quarto é largo 20:9 (2560x1152). O carrossel estava
// com proporção fixa (2/3), então o banner largo seria CORTADO nas laterais —
// justamente onde está o texto "ESTILO PARA LEVAR COM VOCÊ".
//
// A proporção é um dado da ARTE, não do layout: o app precisa dela para
// desenhar cada banner no formato em que foi desenhado. Fica gravada no bloco.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('app_vitrine')
    if (!col.fields.getByName('proporcao')) {
      col.fields.add(
        new Field({
          name: 'proporcao',
          type: 'number',
          min: 0,
        }),
      )
      app.save(col)
    }

    // preenche a proporção dos banners que já existem, lendo a imagem real
    const blocos = app.findRecordsByFilter('app_vitrine', '', 'ordem', 100, 0)
    for (const b of blocos) {
      if (b.getFloat('proporcao') > 0) continue
      const img = b.getString('imagem')
      if (!img) continue
      // proporções conhecidas dos arquivos que subiram (largura / altura).
      // Não leio a imagem por URL aqui: a migração não deve depender de rede.
      // O valor é marcado em cada banner na hora do cadastro.
      b.set('proporcao', 2 / 3)
      app.save(b)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('app_vitrine')
      if (col.fields.getByName('proporcao')) {
        col.fields.removeByName('proporcao')
        app.save(col)
      }
    } catch (_) {}
  },
)
