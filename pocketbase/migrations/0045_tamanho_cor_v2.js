// Migração 0045 — corrige a extração de TAMANHO e COR no catálogo.
//
// A migração 0044 só olhava o ÚLTIMO segmento do nome como tamanho. Errado:
// no cadastro do Tiny a ordem varia.
//
//   "Calça sarja com elastano - AZUL MARINHO - 46"      -> cor, tamanho
//   "Camiseta canelada linha Aruba - P - MARROM"        -> tamanho, cor
//   "Calça jeans super skinny ... - 42"                 -> só tamanho
//
// Resultado do erro: 119 dos 175 publicados ficaram sem tamanho, e o filtro de
// tamanho do app mostrava só 10 opções de um universo bem maior.
//
// Regra nova, sem depender da posição: varre TODOS os segmentos do nome.
//   - o segmento que casa com a lista de tamanhos é o TAMANHO;
//   - um segmento que não é tamanho, não é número e não está na lista de
//     palavras de modelagem, é COR.
// Assim as duas ordens funcionam. Quando o nome não tem nenhum dos dois (peça
// sem variação, perfume), não inventa nada — fica vazio, que é a verdade.
migrate(
  (app) => {
    const TAMS = [
      'PP',
      'P',
      'M',
      'G',
      'GG',
      'XGG',
      'G1',
      'G2',
      'G3',
      '36',
      '37',
      '38',
      '39',
      '40',
      '41',
      '42',
      '43',
      '44',
      '45',
      '46',
      '47',
      '48',
      '49',
      '50',
      '51',
      '52',
      '53',
      '54',
      '55',
      '56',
      'UNICO',
      'ÚNICO',
      'U',
      'UN',
    ]

    // palavras que aparecem no nome e NUNCA são cor
    const NAO_COR = [
      'MASCULINA',
      'FEMININA',
      'MASCULINO',
      'FEMININO',
      'SLIM',
      'REGULAR',
      'PREMIUM',
      'BASICA',
      'BÁSICA',
      'ESSENTIAL',
      'PERFORMANCE',
      'COMFORT',
      'CANELADA',
      'CANELADO',
      'LISA',
      'LISO',
      'ESTAMPA',
      'ESTAMPADA',
      'ALFAIATARIA',
      'JEANS',
      'SARJA',
      'POLO',
      'INFANTIL',
      'JUVENIL',
      'TERMICA',
      'TÉRMICA',
      'CLASSIC',
      'CLASSICA',
      'CLÁSSICA',
      'FIT',
      'LOOSE',
      'SKINNY',
      'SUPER',
      'DESTROY',
      'CARGO',
      'JOGGER',
      'HENLEY',
      'COTTON',
      'ALGODAO',
      'ALGODÃO',
      'ESSENCIA',
      'ESSÊNCIA',
      'PARFUM',
      'INTENSE',
      'ARGENTINO',
      'FEMININO',
      'MASC',
      'COURO',
      'LEGITIMO',
      'LEGÍTIMO',
      'LINHA',
      'COLECAO',
      'COLEÇÃO',
      'URBAN',
      'AUTHENTIC',
      'CORE',
      'ARUBA',
      'CAUNT',
      'HIGHSTIL',
      'FOREVER',
      'PARTY',
      'STREET',
      'DJ',
    ]

    // o mesmo, mas comparado por pedaço: "essência de Parfum" contém "parfum"
    const ehPalavraDeModelagem = function (seg) {
      const up = String(seg).toUpperCase()
      for (let i = 0; i < NAO_COR.length; i++) {
        const p = NAO_COR[i]
        if (up === p) return true
        if (p.length >= 5 && up.indexOf(p) >= 0) return true
      }
      return false
    }

    const todos = app.findRecordsByFilter('products', '', 'name', 5000, 0)
    let comTam = 0
    let comCor = 0
    let semNada = 0
    let corrigidos = 0

    for (const r of todos) {
      const nome = String(r.getString('name') || '')
      const partes = nome.split(' - ')
      let tam = ''
      let cor = ''

      // ---- tamanho: o primeiro segmento que casa com a lista ----
      // Se houver mais de um (nome com "P" no meio e "42" no fim), prefere o
      // ÚLTIMO: na convenção do cadastro o tamanho fecha o nome quando os dois
      // aparecem.
      for (let i = 0; i < partes.length; i++) {
        const seg = String(partes[i] || '')
          .trim()
          .toUpperCase()
        if (TAMS.indexOf(seg) >= 0) {
          tam = seg === 'ÚNICO' || seg === 'U' || seg === 'UN' ? 'UNICO' : seg
        }
      }

      // ---- cor: um segmento que não é tamanho, não é número, não é modelagem
      for (let i = 0; i < partes.length && !cor; i++) {
        const seg = String(partes[i] || '').trim()
        const up = seg.toUpperCase()
        if (!seg) continue
        if (TAMS.indexOf(up) >= 0) continue // é o tamanho
        if (/^\d/.test(seg)) continue // quantidade, numeração, ml
        if (ehPalavraDeModelagem(seg)) continue
        if (seg.length < 3 || seg.length > 30) continue
        // precisa parecer cor: uma ou duas palavras, sem pontuação estranha
        if (!/^[A-Za-zÀ-ÿ\s]+$/.test(seg)) continue
        cor = seg
      }

      let mudou = false
      if (tam) {
        const atual = r.getStringSlice('sizes')
        if (atual.length !== 1 || String(atual[0]).toUpperCase() !== tam) {
          r.set('sizes', [tam])
          mudou = true
        }
        comTam++
      }
      if (cor) {
        const atualCor = String(r.getString('colors') || '').trim()
        if (!atualCor) {
          r.set('colors', cor.slice(0, 60))
          mudou = true
        }
        comCor++
      }
      if (!tam && !cor) semNada++
      if (mudou) {
        app.save(r)
        corrigidos++
      }
    }

    console.log(
      'tamanho e cor v2:',
      'com_tamanho',
      String(comTam),
      'com_cor',
      String(comCor),
      'sem_nada',
      String(semNada),
      'gravados',
      String(corrigidos),
    )
  },
  (app) => {
    // rollback desnecessário: o dado derivado do nome é reprodutível.
  },
)
