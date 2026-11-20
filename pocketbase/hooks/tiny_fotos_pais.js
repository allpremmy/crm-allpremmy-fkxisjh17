// GET /backend/v1/tiny/fotos-pais — testa se a FOTO esta no PAI, nao no filho.
//
// HIPOTESE (a testar): o dono ve foto em TODOS os produtos na tela do Tiny, mas
// a rota /anexos devolve [] em 90% dos filhos. Duas explicacoes possiveis:
//   (a) o Tiny mostra no filho a foto do PAI (heranca de vitrine)
//   (b) existe outro campo/rota com a imagem
//
// Esta rota pega os MODELOS (is_modelo = true) e verifica cada um:
//   - tem anexo proprio?
//   - quantos filhos tem?
//   - se o pai tem foto, os filhos podem usar a mesma
//
// Devolve a contagem, para eu decidir se vale copiar a foto do pai para os filhos.
routerAdd('GET', '/backend/v1/tiny/fotos-pais', (e) => {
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
    String(q.forcar) === '1'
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

  // ---- pega os modelos ----
  let todos = []
  try {
    todos = $app.findRecordsByFilter('products', '', '-updated', 5000, 0)
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 150) })
  }

  const modelos = []
  for (let i = 0; i < todos.length; i++) {
    if (todos[i].getBool('is_modelo')) modelos.push(todos[i])
  }

  const limite = Math.min(15, Math.max(1, parseInt(q.limite, 10) || 12))
  const amostra = []
  let comFoto = 0
  let semFoto = 0

  for (let i = 0; i < Math.min(limite, modelos.length); i++) {
    const m = modelos[i]
    const tid = m.getString('tiny_id')
    if (!tid) continue
    try {
      const res = $http.send({
        url:
          'https://api.tiny.com.br/public-api/v3/produtos/' + encodeURIComponent(tid) + '/anexos',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeout: 25,
      })
      const st = res.status !== undefined && res.status !== null ? res.status : res.statusCode
      if (st === 429) break
      let lista = res.json
      if (!lista && res.body) {
        try {
          const txt =
            typeof res.body === 'string' ? res.body : new TextDecoder('utf-8').decode(res.body)
          lista = JSON.parse(txt)
        } catch (_) {
          lista = null
        }
      }
      const qtd = Array.isArray(lista) ? lista.length : 0
      if (qtd > 0) comFoto++
      else semFoto++

      const urlPai = qtd > 0 ? String(lista[0].url || '') : ''

      // conta os filhos deste modelo
      let filhos = 0
      let filhosSemFoto = 0
      for (let j = 0; j < todos.length; j++) {
        if (todos[j].getString('parent_tiny_id') === tid) {
          filhos++
          const v = todos[j].get('image_url')
          if (v === '' || v === null || v === undefined) filhosSemFoto++
        }
      }

      amostra.push({
        modelo: String(m.getString('name') || '').slice(0, 50),
        sku: m.getString('sku'),
        tiny_id: tid,
        anexos_no_pai: qtd,
        url_pai: urlPai.slice(0, 90),
        qtd_filhos: filhos,
        filhos_sem_foto: filhosSemFoto,
      })
    } catch (err) {
      amostra.push({ tiny_id: tid, erro: String(err).slice(0, 80) })
    }
  }

  return e.json(200, {
    ok: true,
    modelos_no_crm: modelos.length,
    verificados: amostra.length,
    pais_com_foto: comFoto,
    pais_sem_foto: semFoto,
    amostra: amostra,
    conclusao:
      comFoto > 0
        ? 'ALGUNS PAIS TEM FOTO. Vale copiar a foto do pai para os filhos sem foto — a vitrine fica completa e o cliente ve a peca.'
        : 'Nem os pais tem foto em /anexos. A foto que o dono ve no Tiny deve vir de outro lugar — preciso que ele confirme onde.',
  })
})
