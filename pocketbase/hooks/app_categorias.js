// GET /backend/v1/app/categorias — abas do catalogo do app.
//
// CORRECAO 14/11/2026: antes contava o catalogo INTEIRO (3.417 produtos) e
// mostrava 7 abas, sendo que 6 abriam "Nada encontrado" — porque o app agora
// e vitrine curada e so tem o que foi publicado. Cliente que toca em
// "Camisetas" e ve vazio desinstala.
//
// Regra nova:
//   - conta APENAS produto publicado (no_app) e ativo;
//   - mostra so categoria com pelo menos MIN_SKUS itens (evita aba vazia);
//   - conta em memoria, porque filtro com literal de string falha aqui.
routerAdd('GET', '/backend/v1/app/categorias', (e) => {
  const MIN_SKUS = 1 // pode subir para 12 quando o catalogo crescer

  const labels = {
    camisa: 'Camisas',
    camiseta: 'Camisetas',
    calca: 'Calcas',
    bermuda: 'Bermudas',
    terno: 'Ternos',
    jaqueta: 'Jaquetas',
    acessorio: 'Acessorios',
    perfume: 'Perfumaria',
    regata: 'Regatas',
    sueter: 'Sueteres',
    mochila: 'Mochilas',
    bolsa: 'Bolsas e Pochettes',
    infantil: 'Infantil',
    outro: 'Outros',
  }

  const count = {}
  let publicados = 0

  const todos = $app.findRecordsByFilter('products', '', '-stock', 5000, 0)
  for (let i = 0; i < todos.length; i++) {
    const r = todos[i]
    if (!r.getBool('active')) continue
    if (!r.getBool('no_app')) continue // <-- a trava de publicacao
    publicados++

    let c = r.getString('category')
    if (!c) {
      const n = r.getString('name').toLowerCase()
      if (r.getString('segment') === 'perfumaria') c = 'perfume'
      else if (n.indexOf('camiseta') >= 0) c = 'camiseta'
      else if (n.indexOf('camisa') >= 0) c = 'camisa'
      else if (n.indexOf('bermuda') >= 0 || n.indexOf('short') >= 0) c = 'bermuda'
      else if (n.indexOf('calca') >= 0 || n.indexOf('cal\u00e7a') >= 0) c = 'calca'
      else if (n.indexOf('jaqueta') >= 0 || n.indexOf('blazer') >= 0) c = 'jaqueta'
      else if (n.indexOf('terno') >= 0) c = 'terno'
      else c = 'outro'
    }
    count[c] = (count[c] || 0) + 1
  }

  const items = []
  for (const key in count) {
    if (count[key] < MIN_SKUS) continue
    items.push({ id: key, label: labels[key] || key, count: count[key] })
  }
  items.sort(function (a, b) {
    return b.count - a.count
  })

  return e.json(200, { total: publicados, items: items })
})
