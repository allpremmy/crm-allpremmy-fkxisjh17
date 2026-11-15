// Migração 0044 — preenche COR e TAMANHO em todo o catálogo a partir do nome.
//
// Descoberto em 14/11/2026: `products.sizes` está vazio em 100% do catálogo e
// `products.colors` também. Os dois dados existem, mas só no NOME do produto:
//   "Calça sarja com elastano - AZUL MARINHO - 46"
//   "Camiseta fio 40.1 básica - M"
//   "Camisa Gola Polo Highstil white regular - M"
//
// Sem isso o filtro de tamanho e de cor do app não tinha de onde montar a
// lista de opções, e a tela mostrava filtro vazio.
//
// Esta migração roda uma vez, no servidor, sem chamar o Tiny. O importador de
// dimensões (tiny_dimensoes.js) passou a fazer o mesmo em produto novo.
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
    ]

    // palavras que aparecem no penúltimo segmento mas NÃO são cor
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
      'COM ELastano',
      'ELASTANO',
      'C/ELASTANO',
      'C/ ELASTANO',
    ]

    const todos = app.findRecordsByFilter('products', '', 'name', 5000, 0)
    let comTam = 0
    let comCor = 0
    let semNada = 0

    for (const r of todos) {
      const nome = String(r.getString('name') || '')
      const partes = nome.split(' - ')
      let tam = ''
      let cor = ''

      if (partes.length >= 2) {
        const ultimo = String(partes[partes.length - 1] || '')
          .trim()
          .toUpperCase()
        if (TAMS.indexOf(ultimo) >= 0) {
          tam = ultimo === 'ÚNICO' || ultimo === 'U' ? 'UNICO' : ultimo
          if (partes.length >= 3) {
            const candidata = String(partes[partes.length - 2] || '').trim()
            const up = candidata.toUpperCase()
            const ehNumerico = /^\d+$/.test(candidata)
            const ehTam = TAMS.indexOf(up) >= 0
            const ehProibida = NAO_COR.some(function (p) {
              return (
                up === String(p).toUpperCase() ||
                (up.indexOf(String(p).toUpperCase()) === 0 && p.length > 4)
              )
            })
            if (
              candidata.length >= 3 &&
              candidata.length <= 30 &&
              !ehNumerico &&
              !ehTam &&
              !ehProibida
            ) {
              cor = candidata
            }
          }
        }
      }

      let mudou = false
      if (tam) {
        const atual = r.getStringSlice('sizes')
        if (atual.length !== 1 || String(atual[0]).toUpperCase() !== tam) {
          r.set('sizes', [tam])
          mudou = true
          comTam++
        }
      }
      if (cor) {
        if (!String(r.getString('colors') || '').trim()) {
          r.set('colors', cor.slice(0, 60))
          mudou = true
          comCor++
        }
      }
      if (!tam && !cor) semNada++
      if (mudou) app.save(r)
    }

    console.log(
      'cores e tamanhos:',
      'com_tamanho',
      String(comTam),
      'com_cor',
      String(comCor),
      'sem_nada',
      String(semNada),
    )
  },
  (app) => {
    // rollback: não apaga nada — o dado preenchido é correto e o importador
    // do Tiny repõe. Reverter para vazio só pioraria a tela.
  },
)
