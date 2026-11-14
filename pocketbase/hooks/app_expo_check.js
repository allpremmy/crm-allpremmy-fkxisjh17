// GET /backend/v1/app/expo-check — valida o EXPO_TOKEN guardado em segredo.
//
// O valor NUNCA sai daqui: a rota usa o segredo para consultar a API do Expo
// e devolve apenas o resultado (usuario, validade). Assim o dono confirma que
// colou o token certo sem que o token trafegue.
routerAdd('GET', '/backend/v1/app/expo-check', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const token = $secrets.get('EXPO_TOKEN') || ''
  if (!token) {
    return e.json(200, { ok: false, motivo: 'EXPO_TOKEN nao esta salvo nos segredos.' })
  }

  // metadados seguros do token (tamanho e prefixo), para o dono conferir se
  // colou inteiro — sem revelar o conteudo
  const info = {
    tamanho: token.length,
    tem_espaco: /\s/.test(token),
    prefixo: token.slice(0, 3) + '...',
    termina_ok: token.length > 30,
  }

  // consulta a API do Expo (GraphQL) para validar o token
  // ATENCAO: nesta versao da API do Expo, o campo `viewer` responde null
  // para token pessoal. Testamos primeiro o `me` (que devolve o usuario dono
  // do token) e, se falhar, tentamos `viewer`.
  const query = '{"query":"query { me { id username email } }"}'
  let valido = false
  let usuario = null
  let http = 0
  let erro = ''

  try {
    const res = $http.send({
      url: 'https://api.expo.dev/graphql',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: query,
      timeout: 30,
    })
    http = res.status !== undefined ? res.status : res.statusCode
    const d = res.json
    const quem = d && d.data ? d.data.me || d.data.viewer : null
    if (quem && (quem.username || quem.id)) {
      valido = true
      usuario = {
        username: quem.username || '',
        email: quem.email || '',
        id: quem.id || '',
      }
    } else if (d && d.errors) {
      erro = JSON.stringify(d.errors).slice(0, 300)
    } else {
      // token aceito (HTTP 200) mas sem dados: guarda a resposta crua resumida
      erro = 'resposta sem usuario: ' + JSON.stringify(d || {}).slice(0, 250)
    }
  } catch (err) {
    erro = String(err).slice(0, 200)
  }

  return e.json(200, {
    ok: valido,
    http: http,
    usuario: usuario,
    info_token: info,
    erro: erro,
  })
})
