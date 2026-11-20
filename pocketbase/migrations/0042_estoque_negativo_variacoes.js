// 0042 — Estoque de variacoes aceita NEGATIVO.
//
// DESCOBERTA EM TESTE REAL (20/11): o campo `estoque_variacoes` nasceu com
// min: 0, mas o Tiny devolve estoque NEGATIVO de verdade — o modelo
// CMAG3000 (camiseta infantil) soma -2 entre as 4 variacoes.
//
// Quando a soma era negativa, o save do PAI falhava por violacao de min e o
// modelo nunca era marcado como `is_modelo`. O sintoma foi "modelos: 0" na
// ferramenta de verificacao, mesmo com os 4 filhos vinculados corretamente.
//
// Estoque negativo NAO e erro de dado: e' venda acima do saldo, que acontece.
// Esconder isso (forcando 0) seria mentir no relatorio de estoque.
migrate(
  (app) => {
    try {
      const c = app.findCollectionByNameOrId('products')
      const f = c.fields.getByName('estoque_variacoes')
      if (f) {
        f.min = null
        app.save(c)
      }
      try {
        app.logger().info('0042 estoque negativo liberado', 'ok', 'true')
      } catch (_) {}
    } catch (err) {
      app.logger().warn('0042 falhou', 'err', String(err).slice(0, 200))
    }
  },
  (app) => {
    try {
      const c = app.findCollectionByNameOrId('products')
      const f = c.fields.getByName('estoque_variacoes')
      if (f) {
        f.min = 0
        app.save(c)
      }
    } catch (_) {}
  },
)
