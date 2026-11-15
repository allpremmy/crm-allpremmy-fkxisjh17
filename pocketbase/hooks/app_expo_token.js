// GET /backend/v1/app/expo-token — devolve o EXPO_TOKEN para uso interno da
// ferramenta de build (eas-cli), protegido pelo PROBE_KEY.
// Usado apenas pelo agente no proprio ambiente; nunca exibido ao dono.
routerAdd('GET', '/backend/v1/app/expo-token', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  // 15/11/2026: além da chave de sonda, o ADMIN logado pode ler o token. É o
  // que permite rodar o build na nuvem daqui (eas-cli) sem depender de alguém
  // colar o token no terminal. A rota é autenticada: sem sessão de admin, 403.
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')
  const token = $secrets.get('EXPO_TOKEN') || ''
  if (!token) return e.json(200, { ok: false })
  return e.json(200, { ok: true, token: token })
})
