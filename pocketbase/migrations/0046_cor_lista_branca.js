// Migração 0046 — COR por LISTA BRANCA de cores.
//
// A versão anterior (0045) aceitava qualquer segmento do nome que não fosse
// tamanho nem palavra de modelagem. Funcionou na maioria, mas produziu lixo:
//   "Camisa Gola Polo"   -> virou cor de um produto
//   "Vermelha G"         -> o "G" colou na cor
//   "cores vibrantes"    -> texto de marketing virou cor
//
// Correção: agora só é cor o que está na lista de cores do vestuário. Se não
// estiver, fica vazio — e o filtro de cor mostra só o que é cor de verdade.
// Também normaliza o gênero: PRETA/PRETO são a mesma cor para o filtro.
migrate(
  (app) => {
    // cor canônica -> variações aceitas no nome
    const CORES = [
      ['PRETO', ['PRETO', 'PRETA', 'BLACK', 'NEGRO', 'NEGRA']],
      ['BRANCO', ['BRANCO', 'BRANCA', 'WHITE', 'OFF WHITE', 'OFFWHITE']],
      ['CINZA', ['CINZA', 'CINZA MESCLA', 'MESCLA', 'GRAFITE', 'GRAFITE ESCURO', 'CHUMBO', 'GRAY']],
      ['AZUL MARINHO', ['AZUL MARINHO', 'MARINHO', 'NAVY', 'AZUL ESCURO']],
      ['AZUL ROYAL', ['AZUL ROYAL', 'ROYAL']],
      [
        'AZUL',
        ['AZUL', 'BLUE', 'AZUL CLARO', 'AZUL MEDIO', 'AZUL MÉDIO', 'AZUL BEBE', 'AZUL BEBÊ'],
      ],
      ['VERDE', ['VERDE', 'GREEN', 'VERDE MILITAR', 'VERDE MUSGO', 'MUSGO', 'MILITAR']],
      ['VERDE PALMEIRA', ['VERDE PALMEIRA', 'PALMEIRA']],
      ['VERDE BEBÊ', ['VERDE BEBÊ', 'VERDE BEBE']],
      [
        'VERMELHO',
        ['VERMELHO', 'VERMELHA', 'RED', 'RUBI', 'VINHO', 'BORDO', 'BURGUNDY', 'GRENÁ', 'GRENA'],
      ],
      ['ROSA', ['ROSA', 'PINK', 'ROSE', 'ROSA BEBE', 'ROSA BEBÊ']],
      ['ROXO', ['ROXO', 'ROXA', 'PURPLE', 'VIOLETA', 'LILAS']],
      ['MARROM', ['MARROM', 'MARROM CAFE', 'CAFE', 'CAFÉ', 'CHOCOLATE', 'CASTANHO']],
      ['CARAMELO', ['CARAMELO', 'CARAMEL', 'MEL', 'AREIA']],
      ['BEGE', ['BEGE', 'BÉS', 'CREME', 'OFF', 'NATURAL', 'CRU']],
      ['CÁQUI', ['CÁQUI', 'CAQUI', 'KHAKI', 'KAKI']],
      ['AMARELO', ['AMARELO', 'AMARELA', 'YELLOW', 'MOSTARDA']],
      ['LARANJA', ['LARANJA', 'ORANGE', 'CORAL', 'SALMÃO', 'SALMAO']],
      ['DOURADO', ['DOURADO', 'DOURADA', 'GOLD']],
      ['PRATA', ['PRATA', 'PRATEADO', 'SILVER']],
      ['BRONZE', ['BRONZE', 'COBRE']],
      ['NUDE', ['NUDE', 'PÊSSEGO', 'PESSEGO', 'CHAMPANHE']],
      ['MULTICOR', ['MULTICOR', 'COLORIDO', 'ESTAMPADO FLORAL']],
    ]

    const semAcento = function (s) {
      return String(s || '')
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
    }

    // mapa: variação normalizada -> cor canônica
    const mapa = {}
    for (let i = 0; i < CORES.length; i++) {
      const canonica = CORES[i][0]
      const variacoes = CORES[i][1]
      for (let k = 0; k < variacoes.length; k++) {
        mapa[semAcento(variacoes[k])] = canonica
      }
      mapa[semAcento(canonica)] = canonica
    }

    const todos = app.findRecordsByFilter('products', '', 'name', 5000, 0)
    let comCor = 0
    let limpas = 0
    let corrigidas = 0

    for (const r of todos) {
      const nome = String(r.getString('name') || '')
      const atual = String(r.getString('colors') || '').trim()

      // procura uma cor conhecida em qualquer segmento do nome
      const partes = nome.split(' - ')
      let achada = ''
      for (let i = 0; i < partes.length && !achada; i++) {
        const seg = String(partes[i] || '').trim()
        if (!seg) continue
        const norm = semAcento(seg)
        if (mapa[norm]) {
          achada = mapa[norm]
          continue
        }
        // segmento com duas palavras: "AZUL MARINHO", "VERDE MILITAR"
        // testa do mais longo para o mais curto, para não casar "AZUL" antes
        // de "AZUL MARINHO"
        const palavras = norm.split(/\s+/)
        for (let n = palavras.length; n >= 1 && !achada; n--) {
          for (let ini = 0; ini + n <= palavras.length && !achada; ini++) {
            const trecho = palavras.slice(ini, ini + n).join(' ')
            if (mapa[trecho]) achada = mapa[trecho]
          }
        }
      }

      if (achada) {
        if (atual !== achada) {
          r.set('colors', achada)
          app.save(r)
          corrigidas++
        }
        comCor++
      } else if (atual) {
        // tinha cor inventada pela versão anterior: limpa
        r.set('colors', '')
        app.save(r)
        limpas++
      }
    }

    console.log(
      'cor por lista branca:',
      'com_cor',
      String(comCor),
      'corrigidas',
      String(corrigidas),
      'limpas',
      String(limpas),
    )
  },
  (app) => {
    // derivado do nome: reprodutível, sem rollback necessário.
  },
)
