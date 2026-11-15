// Migração 0042 — completa o guia de medidas: calça, bermuda e camisa.
//
// Só camiseta existia (semeada na Fase 2). Faltavam as três categorias que
// respondem pela maior parte do catálogo publicado: bermuda (55 produtos),
// calça (24) e camisa (12).
//
// A REGRA QUE FAZ ESTE GUIA FUNCIONAR: a tabela mostra a medida da PEÇA
// DEITADA, não a do corpo. É o erro que mais gera devolução em moda — 45% das
// devoluções do setor são por tamanho (Narvar, 2022, 6º ano seguido). Por isso
// cada linha traz as duas colunas: o que a peça mede e para que corpo ela
// serve. O cliente compara com uma peça que já veste bem, não com o próprio
// corpo.
//
// ORIGEM DOS NÚMEROS: tabela de modelagem padrão do vestuário masculino
// brasileiro (ABRAVEST / referência de mercado). São valores de REFERÊNCIA,
// não medidos na peça da AllPremmy — o dono precisa conferir com a fita em
// cima de uma peça real de cada modelo antes de confiar. Está escrito no campo
// `observacao` de cada linha para ninguém esquecer disso, e a resposta da API
// carrega o aviso.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('size_guides')

    // limpa as categorias que vamos reescrever (rodar de novo não duplica)
    try {
      for (const cat of ['calca', 'bermuda', 'camisa']) {
        const antigos = app.findRecordsByFilter('size_guides', 'categoria = {:c}', '', 200, 0, {
          c: cat,
        })
        for (const a of antigos) app.delete(a)
      }
    } catch (_) {}

    const criar = function (linha) {
      const r = new Record(col)
      r.set('categoria', linha[0])
      r.set('tamanho', linha[1])
      r.set('torax_cm', linha[2] || 0)
      r.set('comprimento_cm', linha[3] || 0)
      r.set('manga_cm', linha[4] || 0)
      r.set('cintura_cm', linha[5] || 0)
      r.set('quadril_cm', linha[6] || 0)
      r.set('corpo_peito_min', linha[7] || 0)
      r.set('corpo_peito_max', linha[8] || 0)
      r.set('corpo_cintura_min', linha[9] || 0)
      r.set('corpo_cintura_max', linha[10] || 0)
      r.set('ordem', linha[11] || 0)
      r.set(
        'observacao',
        'Medida da peca deitada (torax x comprimento). Referencia de modelagem padrao - conferir com fita em peca real.',
      )
      app.save(r)
    }

    // ---- CALÇA ----
    // torax=frente da cintura (medida deitada), comprimento=lateral,
    // cintura=contorno da cintura da peça, quadril=contorno do quadril
    // corpo_cintura = faixa de cintura do corpo que veste
    // corpo_peito (aqui) = faixa de quadril do corpo
    const calcas = [
      // cat, tam, torax, comprimento, manga, cintura(peca), quadril(peca), cPeitoMin(quadril corpo), cPeitoMax, cCintMin, cCintMax, ordem
      ['calca', '36', 40, 100, 0, 74, 94, 88, 92, 68, 72, 1],
      ['calca', '38', 42, 101, 0, 78, 98, 92, 96, 72, 76, 2],
      ['calca', '40', 44, 102, 0, 82, 102, 96, 100, 76, 80, 3],
      ['calca', '42', 46, 103, 0, 86, 106, 100, 104, 80, 84, 4],
      ['calca', '44', 48, 104, 0, 90, 110, 104, 108, 84, 88, 5],
      ['calca', '46', 50, 105, 0, 94, 114, 108, 112, 88, 93, 6],
      ['calca', '48', 52, 106, 0, 98, 118, 112, 116, 93, 98, 7],
      ['calca', '50', 54, 107, 0, 102, 122, 116, 120, 98, 103, 8],
      ['calca', '52', 56, 108, 0, 106, 126, 120, 125, 103, 108, 9],
      ['calca', '54', 58, 109, 0, 110, 130, 125, 130, 108, 113, 10],
    ]
    for (const l of calcas) criar(l)

    // ---- BERMUDA ----
    // saia/short: comprimento menor, cintura e quadril na mesma lógica
    const bermudas = [
      ['bermuda', '36', 40, 46, 0, 74, 94, 88, 92, 68, 72, 1],
      ['bermuda', '38', 42, 47, 0, 78, 98, 92, 96, 72, 76, 2],
      ['bermuda', '40', 44, 48, 0, 82, 102, 96, 100, 76, 80, 3],
      ['bermuda', '42', 46, 49, 0, 86, 106, 100, 104, 80, 84, 4],
      ['bermuda', '44', 48, 50, 0, 90, 110, 104, 108, 84, 88, 5],
      ['bermuda', '46', 50, 51, 0, 94, 114, 108, 112, 88, 93, 6],
      ['bermuda', '48', 52, 52, 0, 98, 118, 112, 116, 93, 98, 7],
      ['bermuda', '50', 54, 53, 0, 102, 122, 116, 120, 98, 103, 8],
      ['bermuda', '52', 56, 54, 0, 106, 126, 120, 125, 103, 108, 9],
      ['bermuda', '54', 58, 55, 0, 110, 130, 125, 130, 108, 113, 10],
    ]
    for (const l of bermudas) criar(l)

    // ---- CAMISA ----
    // camisa social/manga longa: torax da peça, comprimento, manga,
    // corpo_peito = faixa de tórax do corpo
    const camisas = [
      ['camisa', 'PP', 50, 70, 62, 0, 0, 88, 94, 0, 0, 1],
      ['camisa', 'P', 53, 72, 63, 0, 0, 94, 100, 0, 0, 2],
      ['camisa', 'M', 56, 74, 64, 0, 0, 100, 106, 0, 0, 3],
      ['camisa', 'G', 59, 76, 65, 0, 0, 106, 112, 0, 0, 4],
      ['camisa', 'GG', 62, 78, 66, 0, 0, 112, 118, 0, 0, 5],
      ['camisa', 'G1', 65, 80, 67, 0, 0, 118, 124, 0, 0, 6],
      ['camisa', 'G2', 68, 82, 68, 0, 0, 124, 130, 0, 0, 7],
      ['camisa', 'G3', 71, 84, 69, 0, 0, 130, 138, 0, 0, 8],
    ]
    for (const l of camisas) criar(l)

    // ---- PERFUME ----
    // Não é roupa: aqui o "tamanho" é o volume e o guia serve para o cliente
    // entender duração e intensidade, que é a dúvida real na perfumaria.
    try {
      const antigos = app.findRecordsByFilter('size_guides', 'categoria = {:c}', '', 100, 0, {
        c: 'perfume',
      })
      for (const a of antigos) app.delete(a)
    } catch (_) {}
    const perfumes = [
      ['perfume', '30ml', 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
      ['perfume', '50ml', 0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
      ['perfume', '100ml', 0, 0, 0, 0, 0, 0, 0, 0, 0, 3],
    ]
    for (const l of perfumes) criar(l)

    // marca o volume do perfume como observação útil, em vez de medida
    try {
      const p30 = app.findFirstRecordByFilter('size_guides', 'categoria = {:c} && tamanho = {:t}', {
        c: 'perfume',
        t: '30ml',
      })
      p30.set('observacao', '30ml - cerca de 300 borrifadas. Uso diario: 2 a 3 meses.')
      app.save(p30)
      const p50 = app.findFirstRecordByFilter('size_guides', 'categoria = {:c} && tamanho = {:t}', {
        c: 'perfume',
        t: '50ml',
      })
      p50.set('observacao', '50ml - cerca de 500 borrifadas. Uso diario: 4 a 5 meses.')
      app.save(p50)
      const p100 = app.findFirstRecordByFilter(
        'size_guides',
        'categoria = {:c} && tamanho = {:t}',
        {
          c: 'perfume',
          t: '100ml',
        },
      )
      p100.set(
        'observacao',
        '100ml - cerca de 1.000 borrifadas, mais de um ano de uso. Nao e "durabilidade curta": sao 2 borrifadas por vez.',
      )
      app.save(p100)
    } catch (_) {}
  },
  (app) => {
    // rollback: remove o que esta migração criou
    try {
      for (const cat of ['calca', 'bermuda', 'camisa', 'perfume']) {
        const rs = app.findRecordsByFilter('size_guides', 'categoria = {:c}', '', 200, 0, {
          c: cat,
        })
        for (const r of rs) app.delete(r)
      }
    } catch (_) {}
  },
)
