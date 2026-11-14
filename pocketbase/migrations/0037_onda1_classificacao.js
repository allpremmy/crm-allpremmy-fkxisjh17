// 0037 — ONDA 1: classificação da base (autorizada pelo dono em 14/11/2026).
//
// Contexto: a agenda do telefone tem 3.615 contatos desde 2019, mas o ERP só
// tem 8 meses. Não dá para saber pelo histórico quem comprou. O que dá para
// saber é o que o próprio dono escreveu no nome: "Cliente Fulano",
// "For. Beltrano", "Fabricante X".
//
// O que esta migração faz:
//   1. cria os rótulos que faltavam em contacts.tipo: sem_nome (contato de
//      WhatsApp que não informou nome — o dono disse que são importantes e
//      precisam ser recuperados), indefinido (não dá para saber) e sistema
//      (registro genérico do ERP, não é pessoa).
//   2. classifica TODOS os contatos pelo prefixo do nome.
//   3. marca "Consumidor Final" como sistema: no Tiny ele concentra 198
//      pedidos de balcão e estava sendo calculado como o MELHOR cliente da
//      base (RFM 555, campeão, R$ 40.593). Ele não é pessoa, é o balcão.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('contacts')
    const tipo = col.fields.getByName('tipo')
    const novos = ['sem_nome', 'indefinido', 'sistema']
    let mudou = false
    novos.forEach(function (v) {
      if (tipo.values.indexOf(v) < 0) {
        tipo.values = tipo.values.concat([v])
        mudou = true
      }
    })
    if (mudou) app.save(col)

    const lista = app.findRecordsByFilter('contacts', '', '', 5000, 0)
    const cont = { cliente: 0, fornecedor: 0, sem_nome: 0, indefinido: 0, sistema: 0 }

    for (let i = 0; i < lista.length; i++) {
      const c = lista[i]
      const nome = String(c.getString('name') || '').trim()
      const baixo = nome.toLowerCase()
      // sem acento, sem ponto: "for." precisa virar "for"
      const limpo = baixo
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[.]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      const primeira = limpo.split(' ')[0] || ''

      let rotulo = 'indefinido'

      // ---- 1) registro genérico do ERP (balcão, não é pessoa) ----
      if (
        limpo === 'consumidor final' ||
        limpo === 'cliente' ||
        limpo === 'sem nome' ||
        limpo === 'cliente.' ||
        limpo === 'balcao'
      ) {
        rotulo = 'sistema'
      } else if (/^cliente\s+allpremmy\s*\d*$/.test(limpo) || /^cliente\s*\d+$/.test(limpo)) {
        // ---- 2) contato de WhatsApp que nunca informou o nome ----
        // (o dono pediu: são importantes, entrar na recuperação)
        rotulo = 'sem_nome'
      } else if (
        primeira === 'for' ||
        primeira === 'forn' ||
        primeira === 'fornecedor' ||
        primeira === 'fornecedores' ||
        primeira === 'fabricante' ||
        primeira === 'fabrica' ||
        primeira === 'fábrica'
      ) {
        rotulo = 'fornecedor'
      } else if (
        limpo.indexOf('fornecedor') >= 0 ||
        limpo.indexOf('fabricante') >= 0 ||
        limpo.indexOf('fabrica') >= 0 ||
        limpo.indexOf('atacadista') >= 0 ||
        limpo.indexOf('confec') >= 0 ||
        limpo.indexOf('transportadora') >= 0 ||
        limpo.indexOf('motoboy') >= 0 ||
        limpo.indexOf('transportes') >= 0 ||
        limpo.indexOf('turismo') >= 0 ||
        limpo.indexOf('sedex') >= 0 ||
        limpo.indexOf('correio') >= 0 ||
        limpo.indexOf('frete') >= 0 ||
        limpo.indexOf('grafica') >= 0 ||
        limpo.indexOf('etiqueta') >= 0 ||
        limpo.indexOf('tecido') >= 0
      ) {
        rotulo = 'fornecedor'
      } else if (
        primeira === 'cliente' ||
        primeira === 'clientes' ||
        primeira === 'cli' ||
        primeira === 'cliwnte' ||
        primeira === 'clinte' ||
        limpo.indexOf('lojista') >= 0 ||
        limpo.indexOf('revenda') >= 0 ||
        limpo.indexOf('loja ') === 0
      ) {
        rotulo = 'cliente'
      }

      c.set('tipo', rotulo)
      cont[rotulo] = (cont[rotulo] || 0) + 1

      // fornecedor não entra em campanha de venda nem em régua de recompra
      if (rotulo === 'fornecedor' || rotulo === 'sistema') {
        c.set('recompra_paused', true)
        c.set('recompra_next_at', '')
      }
      // sem nome: fica na fila de recuperação, mas sem oferta até alguém
      // confirmar que é cliente
      if (rotulo === 'sem_nome') {
        c.set('recompra_paused', false)
      }

      app.save(c)
    }

    app.logger().info('onda 1 classificacao', 'resumo', JSON.stringify(cont))
  },
  (app) => {
    const col = app.findCollectionByNameOrId('contacts')
    const tipo = col.fields.getByName('tipo')
    tipo.values = tipo.values.filter(function (v) {
      return ['sem_nome', 'indefinido', 'sistema'].indexOf(v) < 0
    })
    app.save(col)
  },
)
