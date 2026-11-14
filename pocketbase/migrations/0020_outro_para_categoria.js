// 0020 — fecha a categorização: as 51 peças que sobraram em "outro" são duas
// famílias claras que o nome identifica sem dúvida:
//   "Gola Polo em V canelada..."  -> camiseta polo (é peça de vestuário, não gola)
//   "Porta cartão masculina..."   -> acessorio
// Sem isso, 51 peças ficam invisíveis em relatório de mix e no filtro do app.
migrate(
  (app) => {
    const regras = [
      { marca: 'porta cartao', cat: 'acessorio' },
      { marca: 'gola polo', cat: 'camiseta' },
    ]
    let n = 0
    const lista = app.findRecordsByFilter('products', 'category = "outro"', 'name', 1000, 0)
    for (let i = 0; i < lista.length; i++) {
      const r = lista[i]
      const nome = String(r.getString('name')).toLowerCase()
      for (let j = 0; j < regras.length; j++) {
        if (nome.indexOf(regras[j].marca) >= 0) {
          r.set('category', regras[j].cat)
          app.save(r)
          n++
          break
        }
      }
    }
    app.logger().info('outro para categoria', 'total', String(n))
  },
  (app) => {
    // volta só o que esta migração tocou; o histórico fica preservado na 0019
  },
)
