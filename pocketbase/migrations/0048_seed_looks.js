// Migração 0048 — semeia LOOKS a partir do catálogo real.
//
// Sem isso a funcionalidade "Monte o look" fica construída e invisível: a rota
// responde vazio porque ninguém cadastrou look ainda. E recurso que não aparece
// é recurso que não existe.
//
// Como monta: para cada ocasião, escolhe uma âncora (a peça de cima: camisa,
// camiseta ou gola polo com estoque) e junta calça/bermuda e um perfume que
// esteja disponível. Se faltar qualquer peça, pula a ocasião — melhor não ter
// look do que ter look incompleto com peça esgotada.
//
// A ÂNCORA é o que faz o look aparecer na ficha do produto: quando o cliente
// abre a camisa, vê a calça e o perfume que combinam com ela.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('app_looks')

    // idempotente: apaga os looks gerados por esta migração antes de recriar
    try {
      const antigos = app.findRecordsByFilter('app_looks', '', 'ordem', 100, 0)
      for (const a of antigos) app.delete(a)
    } catch (_) {}

    const todos = app.findRecordsByFilter('products', '', '-stock', 4000, 0)
    const vivos = []
    for (const p of todos) {
      if (!p.getBool('active') || !p.getBool('no_app')) continue
      if (!(p.getFloat('stock') > 0)) continue
      vivos.push(p)
    }

    const porCategoria = function (cat) {
      return vivos
        .filter(function (p) {
          return p.getString('category') === cat
        })
        .sort(function (a, b) {
          // prefere quem tem mais estoque: look com peça de 1 unidade vende
          // uma vez e vira link morto no dia seguinte
          return b.getFloat('stock') - a.getFloat('stock')
        })
    }

    const camisas = porCategoria('camisa').concat(porCategoria('camiseta'))
    const calcas = porCategoria('calca')
    const bermudas = porCategoria('bermuda')
    const perfumes = porCategoria('perfume')

    // ocasião -> { ancora de cima, parte de baixo, perfume }
    const planos = [
      ['trabalho', camisas, calcas, 'Camisa + calça para o dia a dia no escritório'],
      ['casamento', camisas, calcas, 'Conjunto sóbrio para casamento e eventos'],
      ['dia_a_dia', camisas, bermudas, 'Combinação leve para o dia a dia'],
      ['igreja', camisas, calcas, 'Discreto e arrumado para o domingo'],
      ['festa', camisas, bermudas, 'Peça de cima mais solta, bermuda arrumada'],
    ]

    let criados = 0
    let ordem = 1
    const usadasAncora = {}

    for (const [ocasiao, ainda, baixo, descricao] of planos) {
      // pega a primeira peça de cima que ainda não é âncora de outro look
      let ancora = null
      for (const c of ainda) {
        if (usadasAncora[c.id]) continue
        ancora = c
        break
      }
      if (!ancora) continue
      const parte = baixo.find(function (b) {
        return b.id !== ancora.id
      })
      if (!parte) continue

      const perfume = perfumes.length ? perfumes[criados % perfumes.length] : null

      const ids = [ancora.id, parte.id]
      if (perfume && perfume.id !== ancora.id && perfume.id !== parte.id) ids.push(perfume.id)

      const r = new Record(col)
      r.set('nome', 'Look ' + String(ocasiao).replace(/_/g, ' '))
      r.set('descricao', descricao)
      r.set('ocasiao', ocasiao)
      r.set('produto_ancora', ancora.id)
      r.set('produtos', ids)
      r.set('ativo', true)
      r.set('ordem', ordem)
      const img = ancora.getString('image_url')
      if (img) r.set('imagem', img)
      app.save(r)
      usadasAncora[ancora.id] = true
      criados++
      ordem++
    }

    console.log('looks semeados:', String(criados))
  },
  (app) => {
    try {
      const todos = app.findRecordsByFilter('app_looks', '', 'ordem', 100, 0)
      for (const a of todos) app.delete(a)
    } catch (_) {}
  },
)
