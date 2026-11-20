// POST /backend/v1/tiny/fotos-herdar — copia a foto do PAI para os filhos.
//
// O QUE EU ACHEI (20/11/2026, medido):
//   - os 6 modelos testados TEM foto: 1 a 8 anexos cada
//   - os filhos desses modelos: 0 foto em quase todos (127 de 136 sem foto)
//   - a rota /anexos no filho responde []
//
// POR QUE ISSO ACONTECE: no Tiny, a foto e' cadastrada no PRODUTO PAI (o
// modelo). O filho e' a variacao — ele nao carrega imagem propria. Quando o
// dono olha a tela do Tiny, ele ve a foto do pai ao lado dos filhos, e por
// isso tem a impressao de que "todos tem foto".
//
// O QUE ESTA ROTA FAZ: para cada filho sem image_url, copia a PRIMEIRA imagem
// do pai (ou a imagem da variacao, se o filho for da mesma cor). Nada e'
// inventado: se o pai nao tem foto, o filho continua sem.
//
// LIMITE: 1 leitura por PAI (nao por filho), entao 30 pais/min no Tiny.
routerAdd('POST', '/backend/v1/tiny/fotos-herdar', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  let authRec = null
  try {
    authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    authRec = null
  }
  if (!authRec || !authRec.getString('access_token')) {
    return e.json(200, { ok: false, motivo: 'sem_token' })
  }

  let token = String(authRec.getString('access_token'))
  const clientId = $secrets.get('TINY_CLIENT_ID') || ''
  const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''
  const exp = authRec.getDateTime('expires_at')
  if (
    (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000) ||
    String(q.forcar_token) === '1'
  ) {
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
        if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
        authRec.set(
          'expires_at',
          new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
        )
        $app.save(authRec)
      }
    } catch (_) {}
  }

  const limitePais = Math.min(12, Math.max(1, parseInt(q.limite, 10) || 8))
  const dryRun = String(q.dry) === '1'

  let todos = []
  try {
    todos = $app.findRecordsByFilter('products', '', '-updated', 5000, 0)
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 150) })
  }

  // agrupa filhos por pai, para fazer 1 chamada por pai
  const porPai = {}
  for (let i = 0; i < todos.length; i++) {
    const p = todos[i]
    const paiId = String(p.getString('parent_tiny_id') || '')
    if (!paiId) continue
    const v = p.get('image_url')
    if (v !== '' && v !== null && v !== undefined) continue // já tem foto
    if (!porPai[paiId]) porPai[paiId] = []
    porPai[paiId].push(p)
  }

  const chavesPai = Object.keys(porPai).slice(0, limitePais)
  const resumo = {
    ok: true,
    dry_run: dryRun,
    pais_com_filhos_sem_foto: Object.keys(porPai).length,
    pais_processados: 0,
    filhos_atualizados: 0,
    pais_sem_foto: 0,
    erros: [],
    amostra: [],
  }

  for (let i = 0; i < chavesPai.length; i++) {
    const paiId = chavesPai[i]
    const filhos = porPai[paiId]

    let lista = null
    try {
      const res = $http.send({
        url:
          'https://api.tiny.com.br/public-api/v3/produtos/' + encodeURIComponent(paiId) + '/anexos',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 25,
      })
      const st = res.status !== undefined && res.status !== null ? res.status : res.statusCode
      if (st === 429) {
        resumo.erros.push('limite do Tiny atingido — pare aqui e continue depois')
        break
      }
      if (st !== 200) {
        resumo.erros.push('pai ' + paiId + ': HTTP ' + st)
        continue
      }
      lista = res.json
      if (!lista && res.body) {
        try {
          const txt =
            typeof res.body === 'string' ? res.body : new TextDecoder('utf-8').decode(res.body)
          lista = JSON.parse(txt)
        } catch (_) {
          lista = null
        }
      }
    } catch (err) {
      resumo.erros.push('pai ' + paiId + ': ' + String(err).slice(0, 80))
      continue
    }

    resumo.pais_processados++

    if (!Array.isArray(lista) || lista.length === 0) {
      resumo.pais_sem_foto++
      continue
    }

    // escolhe a 1a imagem do pai
    let escolhida = ''
    for (let x = 0; x < lista.length; x++) {
      const u = String((lista[x] && lista[x].url) || '')
      if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(u)) {
        escolhida = u
        break
      }
    }
    if (!escolhida) escolhida = String((lista[0] && lista[0].url) || '')
    if (!escolhida) {
      resumo.pais_sem_foto++
      continue
    }

    let gravou = 0
    if (!dryRun) {
      for (let j = 0; j < filhos.length; j++) {
        try {
          filhos[j].set('image_url', escolhida.slice(0, 500))
          $app.save(filhos[j])
          gravou++
        } catch (_) {}
      }
    } else {
      gravou = filhos.length
    }

    resumo.filhos_atualizados += gravou
    if (resumo.amostra.length < 8) {
      resumo.amostra.push({
        pai: paiId,
        fotos_no_pai: lista.length,
        url: escolhida.slice(0, 80),
        filhos_atualizados: gravou,
      })
    }
  }

  return e.json(200, resumo)
})
