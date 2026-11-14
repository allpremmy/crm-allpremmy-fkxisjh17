// GET /backend/v1/app/produtos/{id} — ficha do produto com preco do tier.
//
// CORRECAO IMPORTANTE (13/11/2026): o campo `sizes` estava vazio em 100% dos
// produtos, porque o Tiny NAO guarda o tamanho num campo — ele poe no NOME.
// Formatos reais encontrados no catalogo:
//   "Bermuda Sarja - 38 - AZUL MARINHO"   -> tamanho 38, cor AZUL MARINHO
//   "Bermuda esportiva tactel - PRETO"    -> sem tamanho, cor PRETO
//   "Bermuda black forever caunt - 42"    -> tamanho 42
//   "Camiseta basica - G"                 -> tamanho G
// Entao o tamanho e extraido do nome aqui, na leitura. Nao mexe no banco.
routerAdd('GET', '/backend/v1/app/produtos/{id}', (e) => {
  const id = e.request.pathValue('id') || ''

  let tier = 'varejo'
  const auth = e.request.header.get('Authorization') || ''
  if (auth.indexOf('Bearer ') === 0) {
    try {
      const u = $app.findAuthRecordByToken(auth.slice(7))
      if (u && u.getString('tier') === 'revendedor' && u.getBool('tier_approved')) {
        tier = 'revendedor'
      }
    } catch (_) {
      tier = 'varejo'
    }
  }

  let r = null
  try {
    r = $app.findRecordById('products', id)
  } catch (err) {
    throw new NotFoundError('Produto nao encontrado.')
  }
  if (!r.getBool('active')) throw new NotFoundError('Produto indisponivel.')
  // TRAVA: produto nao publicado nao existe para quem esta no app
  if (!r.getBool('no_app')) throw new NotFoundError('Produto indisponivel.')

  // ---------------- extrai tamanho e cor do nome ----------------
  const LETRAS = 'PP|P|M|G|GG|G1|G2|G3|XGG|EG|EXG|GGG|UNICO'
  const NOME = String(r.getString('name') || '')

  let tamanho = ''
  let cor = ''
  let base = NOME

  // padrao 1: "... - 38 - AZUL MARINHO" (tamanho numerico no meio, cor no fim)
  const p1 = new RegExp('^(.*?)\\s*[-–]\\s*(\\d{2})\\s*[-–]\\s*(.+)$')
  // padrao 2: "... - AZUL - 38" (cor no meio, tamanho no fim)
  const p2 = new RegExp('^(.*?)\\s*[-–]\\s*([^-–]+?)\\s*[-–]\\s*(\\d{2})$')
  // padrao 3: "... - 42" (so tamanho numerico no fim)
  const p3 = new RegExp('^(.*?)\\s*[-–]\\s*(\\d{2})$')
  // padrao 4: "... - G" (letra no fim)
  const p4 = new RegExp('^(.*?)\\s*[-–]\\s*(' + LETRAS + ')$', 'i')

  let m = p1.exec(NOME)
  if (m) {
    base = m[1].trim()
    tamanho = m[2]
    cor = m[3].trim()
  } else {
    m = p2.exec(NOME)
    if (m) {
      base = m[1].trim()
      cor = m[2].trim()
      tamanho = m[3]
    } else {
      m = p3.exec(NOME)
      if (m) {
        base = m[1].trim()
        tamanho = m[2]
      } else {
        m = p4.exec(NOME)
        if (m) {
          base = m[1].trim()
          tamanho = m[2].toUpperCase()
        }
      }
    }
  }

  // ---------------- irmaos: outros SKUs do mesmo modelo ----------------
  // Um modelo tem varias linhas (tamanho/cor). Reunir permite mostrar a grade
  // inteira na ficha, com o saldo de cada tamanho.
  let irmaos = []
  if (base && base.length >= 6) {
    try {
      irmaos = $app.findRecordsByFilter(
        'products',
        'active = true && name ~ {:q} && id != {:id}',
        'name',
        80,
        0,
        { q: base.replace(/'/g, ''), id: r.id },
      )
    } catch (_) {
      irmaos = []
    }
  }

  const extrairDe = function (nome) {
    let t = ''
    let c = ''
    let mm = p1.exec(String(nome))
    if (mm) {
      t = mm[2]
      c = mm[3].trim()
    } else {
      mm = p2.exec(String(nome))
      if (mm) {
        c = mm[2].trim()
        t = mm[3]
      } else {
        mm = p3.exec(String(nome))
        if (mm) t = mm[2]
        else {
          mm = p4.exec(String(nome))
          if (mm) t = mm[2].toUpperCase()
        }
      }
    }
    return { t: t, c: c }
  }

  // grade: junta o proprio + irmaos, agrupando por tamanho
  const gradeMap = {}
  const considerar = function (rec, atual) {
    const info = extrairDe(rec.getString('name'))
    if (!info.t) return
    const chave = info.t
    if (!gradeMap[chave]) {
      gradeMap[chave] = { tamanho: chave, estoque: 0, cores: [], proprio: false, id: '' }
    }
    const saldo = rec.getFloat('stock') || 0
    gradeMap[chave].estoque += saldo
    if (info.c && gradeMap[chave].cores.indexOf(info.c) < 0) gradeMap[chave].cores.push(info.c)
    if (atual) {
      gradeMap[chave].proprio = true
      gradeMap[chave].id = rec.id
    } else if (!gradeMap[chave].id) {
      // SKU irmao: guarda o id dele para o app mandar no pedido o produto certo
      // (sem isso, comprar o tamanho 48 baixaria o estoque do 42, que e o aberto)
      gradeMap[chave].id = rec.id
    }
  }

  considerar(r, true)
  for (let i = 0; i < irmaos.length; i++) considerar(irmaos[i], false)

  const grade = []
  for (const k in gradeMap) {
    const g = gradeMap[k]
    grade.push({
      tamanho: g.tamanho,
      estoque: g.estoque,
      disponivel: g.estoque > 0,
      cores: g.cores.slice(0, 8),
      // id do SKU daquele tamanho — e ele que o app envia no pedido
      id: g.id,
      este: g.proprio,
    })
  }
  // ordena: numero crescente, depois letra pelo padrao de tamanho
  const ordemLetras = [
    'PP',
    'P',
    'M',
    'G',
    'GG',
    'XGG',
    'G1',
    'G2',
    'G3',
    'EG',
    'EXG',
    'GGG',
    'UNICO',
  ]
  grade.sort(function (a, b) {
    const an = parseInt(a.tamanho, 10)
    const bn = parseInt(b.tamanho, 10)
    if (!isNaN(an) && !isNaN(bn)) return an - bn
    if (!isNaN(an)) return -1
    if (!isNaN(bn)) return 1
    return ordemLetras.indexOf(a.tamanho) - ordemLetras.indexOf(b.tamanho)
  })

  const baseCents = Math.round(r.getFloat('price') * 100)
  // mesmo piso de margem do catálogo (20%): nunca abaixo de custo * 1,25
  let unitCents = baseCents
  if (tier === 'revendedor') {
    unitCents = Math.round((baseCents * 65) / 100)
    const costCents = Math.round(r.getFloat('cost') * 100)
    if (costCents > 0) {
      const piso = Math.ceil(costCents / 0.8)
      if (unitCents < piso) unitCents = piso
    }
  }
  const descontoPct =
    tier === 'revendedor' && baseCents > 0 ? Math.round((1 - unitCents / baseCents) * 100) : 0
  const stock = r.getFloat('stock')

  return e.json(200, {
    tier: tier,
    id: r.id,
    name: r.getString('name'),
    nome_base: base,
    sku: r.getString('sku'),
    category: r.getString('category'),
    segment: r.getString('segment'),
    price: unitCents / 100,
    price_varejo: baseCents / 100,
    discount_pct: descontoPct,
    image_url: r.getString('image_url') || null,
    // sizes agora vem do nome quando o campo esta vazio
    sizes: (function () {
      const doCampo = r.getStringSlice('sizes')
      if (doCampo && doCampo.length) return doCampo
      const lista = []
      for (let i = 0; i < grade.length; i++) lista.push(grade[i].tamanho)
      return lista
    })(),
    cor: cor,
    grade: grade,
    tem_grade: grade.length > 1,
    stock: stock,
    available: stock > 0,
    description: r.getString('notes'),
  })
})
