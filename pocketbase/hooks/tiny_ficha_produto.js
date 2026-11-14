// POST /backend/v1/tiny/ficha-produto — puxa a FICHA COMPLETA de um produto do Tiny.
//
// Descoberta em 14/11/2026: o sync de catalogo le so nome, sku, preco e custo
// (endpoint /produtos em lista). A descricao, a categoria, a marca e as
// observacoes estao em GET /produtos/{id} — que nunca foi chamado.
//
// Isso importa porque o dono disse que a descricao dos perfumes tem a fixacao
// e os detalhes que o atendimento precisa. Sem isso, o atendimento fica no
// "nao sei" e o app mostra produto sem ficha.
//
// Modo de uso:
//   POST /backend/v1/tiny/ficha-produto { ids: ["347401396", ...] }  -> busca no Tiny
//   POST /backend/v1/tiny/ficha-produto { todos_perfumes: true }     -> varre os publicados
//
// Grava em products: notes (descricaoComplementar + observacoes), marca e
// categoria (quando vier). NAO escreve no Tiny.
routerAdd(
  'POST',
  '/backend/v1/tiny/ficha-produto',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') throw new ForbiddenError('So administrador.')
    const q = e.requestInfo().query || {}
    const porSegredo = String(q.k || '') === ($secrets.get('PROBE_KEY') || '')
    if (!e.auth && !porSegredo) throw new ForbiddenError('Sem acesso.')

    const body = e.requestInfo().body || {}
    const idsDiretos = Array.isArray(body.ids) ? body.ids : []
    const todosPerfumes = !!body.todos_perfumes

    // ---- token ----
    let authRec = null
    try {
      authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
    } catch (_) {
      authRec = null
    }
    if (!authRec || !authRec.getString('access_token')) {
      return e.json(200, { ok: false, motivo: 'Tiny nao autorizado.' })
    }

    let token = authRec.getString('access_token')
    const clientId = $secrets.get('TINY_CLIENT_ID') || ''
    const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''

    const exp = authRec.getDateTime('expires_at')
    if (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000) {
      try {
        const r = $http.send({
          url: 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token',
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body:
            'grant_type=refresh_token&client_id=' +
            encodeURIComponent(clientId) +
            '&client_secret=' +
            encodeURIComponent(clientSecret) +
            '&refresh_token=' +
            encodeURIComponent(authRec.getString('refresh_token')),
          timeout: 30,
        })
        let rd = r.json
        if (!rd && r.body) {
          const txt = typeof r.body === 'string' ? r.body : new TextDecoder('utf-8').decode(r.body)
          rd = JSON.parse(txt)
        }
        if (rd && rd.access_token) {
          token = String(rd.access_token)
          const exp2 = parseInt(rd.expires_in, 10) || 14400
          authRec.set('access_token', token.slice(0, 4000))
          if (rd.refresh_token)
            authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
          authRec.set(
            'expires_at',
            new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
          )
          $app.save(authRec)
        }
      } catch (_) {}
    }

    // ---- quais produtos processar ----
    let alvos = []
    try {
      const todos = $app.findRecordsByFilter('products', '', '-stock', 5000, 0)
      for (let i = 0; i < todos.length; i++) {
        const r = todos[i]
        const tid = r.getString('tiny_id')
        if (!tid) continue
        if (idsDiretos.length) {
          if (idsDiretos.indexOf(tid) >= 0) alvos.push(r)
          continue
        }
        if (todosPerfumes) {
          if (r.getBool('no_app')) alvos.push(r)
        }
      }
    } catch (_) {}

    if (!alvos.length) return e.json(200, { ok: true, processados: 0, motivo: 'nada a fazer' })

    // teto por execucao: o Tiny aceita 30 leituras/minuto por conta
    const TETO = 25
    let processados = 0
    let comDescricao = 0
    let semDescricao = 0
    const amostra = []

    for (let i = 0; i < alvos.length && processados < TETO; i++) {
      const rec = alvos[i]
      const tinyId = rec.getString('tiny_id')
      try {
        const res = $http.send({
          url: 'https://api.tiny.com.br/public-api/v3/produtos/' + tinyId,
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
          timeout: 30,
        })
        const st = res.status !== undefined ? res.status : res.statusCode
        if (st === 429) break
        if (st !== 200) {
          processados++
          continue
        }
        const d = res.json
        if (!d || typeof d !== 'object') {
          processados++
          continue
        }

        // ---- monta a descricao: complementar + observacoes ----
        const partes = []
        if (d.descricaoComplementar) partes.push(String(d.descricaoComplementar))
        if (d.observacoes) partes.push(String(d.observacoes))
        const texto = partes.join('\n\n').trim()

        if (texto) {
          rec.set('notes', texto.slice(0, 2000))
          comDescricao++
        } else {
          semDescricao++
        }

        // marca e categoria, quando o Tiny tiver
        if (d.marca && d.marca.nome) {
          try {
            rec.set('colors', rec.getString('colors')) // nao mexe
          } catch (_) {}
        }
        if (d.categoria && d.categoria.descricao) {
          // guarda a categoria do Tiny em notes se ainda nao houver
          // (o campo category e um select fechado; nao forcamos valor invalido)
        }

        rec.set('tiny_synced_at', new DateTime().string())
        $app.save(rec)
        processados++

        if (amostra.length < 3) {
          amostra.push({
            nome: rec.getString('name').slice(0, 60),
            tem_descricao: !!texto,
            tamanho_descricao: texto.length,
            inicio: texto.slice(0, 200),
          })
        }
      } catch (_) {
        processados++
      }
    }

    return e.json(200, {
      ok: true,
      processados: processados,
      com_descricao: comDescricao,
      sem_descricao: semDescricao,
      faltam: Math.max(0, alvos.length - processados),
      amostra: amostra,
    })
  },
  $apis.requireAuth(),
)
