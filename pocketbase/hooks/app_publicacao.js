// Rotas de PUBLICACAO do catalogo do app.
//
// Regra (autorizada pelo dono em 14/11/2026): nada aparece no app sem o
// administrador publicar. O catalogo do Tiny continua inteiro no CRM — o app
// e uma vitrine curada, nao um espelho do ERP.
//
// IMPORTANTE (aprendido no QA): o runtime deste backend executa cada callback
// em VM separado, entao NAO se pode declarar funcao no topo e usar dentro do
// callback (ReferenceError). Todo o codigo fica inline em cada rota.

// ---------------------------------------------------------------------------
// GET /backend/v1/app/publicados
// ---------------------------------------------------------------------------
routerAdd(
  'GET',
  '/backend/v1/app/publicados',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') throw new ForbiddenError('So administrador.')

    const resumo = { total: 0, perfumaria: 0, vestuario: 0, com_foto: 0, com_estoque: 0 }
    const lista = []
    const todos = $app.findRecordsByFilter('products', '', '-stock', 5000, 0)
    for (let i = 0; i < todos.length; i++) {
      const r = todos[i]
      if (!r.getBool('no_app')) continue
      resumo.total++
      if (String(r.getString('segment')) === 'perfumaria') resumo.perfumaria++
      else resumo.vestuario++
      if (r.getString('image_url')) resumo.com_foto++
      if ((r.getFloat('stock') || 0) > 0) resumo.com_estoque++
      if (lista.length < 100) {
        lista.push({
          id: r.id,
          name: r.getString('name'),
          sku: r.getString('sku'),
          category: r.getString('category'),
          stock: r.getFloat('stock'),
          price: r.getFloat('price'),
          image_url: r.getString('image_url') || null,
          publicado_em: r.getString('publicado_em'),
        })
      }
    }
    return e.json(200, { resumo: resumo, itens: lista })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// GET /backend/v1/app/nao-publicados
// ---------------------------------------------------------------------------
routerAdd(
  'GET',
  '/backend/v1/app/nao-publicados',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') throw new ForbiddenError('So administrador.')

    const q = e.requestInfo().query || {}
    const categoria = String(q.categoria || '')
    const comEstoque = q.com_estoque === '1' || q.com_estoque === 'true'

    let total = 0
    const porCategoria = {}
    const lista = []
    const todos = $app.findRecordsByFilter('products', '', '-stock', 5000, 0)
    for (let i = 0; i < todos.length; i++) {
      const r = todos[i]
      if (r.getBool('no_app')) continue
      const cat = r.getString('category') || 'outro'
      porCategoria[cat] = (porCategoria[cat] || 0) + 1
      if (categoria && cat !== categoria) continue
      if (comEstoque && (r.getFloat('stock') || 0) <= 0) continue
      total++
      if (lista.length < 200) {
        lista.push({
          id: r.id,
          name: r.getString('name'),
          sku: r.getString('sku'),
          category: cat,
          stock: r.getFloat('stock'),
          price: r.getFloat('price'),
          image_url: r.getString('image_url') || null,
        })
      }
    }
    return e.json(200, { total: total, por_categoria: porCategoria, itens: lista })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// POST /backend/v1/app/publicar  { ids: [...] }
// ---------------------------------------------------------------------------
routerAdd(
  'POST',
  '/backend/v1/app/publicar',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') throw new ForbiddenError('So administrador.')
    const quem = e.auth.getString('name') || e.auth.getString('email') || 'admin'

    const body = e.requestInfo().body || {}
    const ids = Array.isArray(body.ids) ? body.ids : []
    if (!ids.length) throw new BadRequestError('Informe os ids a publicar.')
    if (ids.length > 500) throw new BadRequestError('Maximo de 500 por vez.')

    const agora = new DateTime().string()
    let ok = 0
    const erros = []
    for (let i = 0; i < ids.length; i++) {
      try {
        const r = $app.findRecordById('products', String(ids[i]))
        r.set('no_app', true)
        r.set('publicado_em', agora)
        r.set('publicado_por', String(quem).slice(0, 120))
        $app.save(r)
        ok++
      } catch (err) {
        erros.push(String(ids[i]) + ': ' + String(err).slice(0, 80))
      }
    }
    return e.json(200, { ok: true, publicados: ok, erros: erros.slice(0, 10) })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// POST /backend/v1/app/despublicar  { ids: [...] }
// ---------------------------------------------------------------------------
routerAdd(
  'POST',
  '/backend/v1/app/despublicar',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') throw new ForbiddenError('So administrador.')

    const body = e.requestInfo().body || {}
    const ids = Array.isArray(body.ids) ? body.ids : []
    if (!ids.length) throw new BadRequestError('Informe os ids a despublicar.')
    if (ids.length > 500) throw new BadRequestError('Maximo de 500 por vez.')

    let ok = 0
    const erros = []
    for (let i = 0; i < ids.length; i++) {
      try {
        const r = $app.findRecordById('products', String(ids[i]))
        r.set('no_app', false)
        $app.save(r)
        ok++
      } catch (err) {
        erros.push(String(ids[i]) + ': ' + String(err).slice(0, 80))
      }
    }
    return e.json(200, { ok: true, despublicados: ok, erros: erros.slice(0, 10) })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// POST /backend/v1/app/publicar-por-filtro
// { segment, categoria, com_estoque, com_foto, despublicar }
// ---------------------------------------------------------------------------
routerAdd(
  'POST',
  '/backend/v1/app/publicar-por-filtro',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') throw new ForbiddenError('So administrador.')
    const quem = e.auth.getString('name') || e.auth.getString('email') || 'admin'

    const body = e.requestInfo().body || {}
    const segment = String(body.segment || '')
    const categoria = String(body.categoria || '')
    const soComEstoque = !!body.com_estoque
    const soComFoto = !!body.com_foto
    const despublicar = !!body.despublicar

    if (!segment && !categoria) {
      throw new BadRequestError('Informe segment ou categoria — publicar tudo nao e permitido.')
    }

    const agora = new DateTime().string()
    let afetados = 0
    const todos = $app.findRecordsByFilter('products', '', '-stock', 5000, 0)
    for (let i = 0; i < todos.length; i++) {
      const r = todos[i]
      if (segment && String(r.getString('segment')) !== segment) continue
      if (categoria && String(r.getString('category')) !== categoria) continue
      if (soComEstoque && (r.getFloat('stock') || 0) <= 0) continue
      if (soComFoto && !r.getString('image_url')) continue
      r.set('no_app', !despublicar)
      if (!despublicar) {
        r.set('publicado_em', agora)
        r.set('publicado_por', String(quem).slice(0, 120))
      }
      $app.save(r)
      afetados++
    }
    return e.json(200, { ok: true, afetados: afetados, despublicar: despublicar })
  },
  $apis.requireAuth(),
)
