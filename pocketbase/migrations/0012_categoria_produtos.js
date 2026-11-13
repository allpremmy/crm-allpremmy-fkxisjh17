// 0012 — preenche a categoria dos produtos a partir do nome.
// O sync do Tiny não traz categoria de produto, então ela é derivada do nome
// (o mesmo critério que a API do app usava em tempo real). Idempotente: só
// toca em quem está sem categoria.
migrate(
  (app) => {
    const derive = function (name, segment) {
      const n = String(name || '').toLowerCase()
      if (segment === 'perfumaria') return 'perfume'
      if (n.indexOf('camiseta') >= 0 || n.indexOf('baby look') >= 0) return 'camiseta'
      if (n.indexOf('camisa') >= 0) return 'camisa'
      if (
        n.indexOf('bermuda') >= 0 ||
        n.indexOf('short') >= 0 ||
        n.indexOf('cueca') >= 0 ||
        n.indexOf('sunga') >= 0
      ) {
        return 'bermuda'
      }
      if (n.indexOf('calca') >= 0 || n.indexOf('calça') >= 0 || n.indexOf('jeans') >= 0) {
        return 'calca'
      }
      if (
        n.indexOf('jaqueta') >= 0 ||
        n.indexOf('blazer') >= 0 ||
        n.indexOf('casaco') >= 0 ||
        n.indexOf('moletom') >= 0
      ) {
        return 'jaqueta'
      }
      if (n.indexOf('terno') >= 0 || n.indexOf('paleto') >= 0 || n.indexOf('paletó') >= 0) {
        return 'terno'
      }
      if (
        n.indexOf('cinto') >= 0 ||
        n.indexOf('bone') >= 0 ||
        n.indexOf('boné') >= 0 ||
        n.indexOf('carteira') >= 0 ||
        n.indexOf('meia') >= 0 ||
        n.indexOf('gravata') >= 0 ||
        n.indexOf('oculos') >= 0 ||
        n.indexOf('óculos') >= 0
      ) {
        return 'acessorio'
      }
      return 'outro'
    }

    const all = app.findRecordsByFilter('products', 'category = ""', '', 0, 0)
    for (let i = 0; i < all.length; i++) {
      const rec = all[i]
      rec.set('category', derive(rec.getString('name'), rec.getString('segment')))
      app.save(rec)
    }
  },
  (app) => {
    // sem volta: a categoria é derivada do nome, não havia dado anterior a perder
  },
)
