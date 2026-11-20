// GET /backend/v1/internal/tiny-refresh — entrega o refresh_token do Tiny ao 2.0.
//
// POR QUE EXISTE: o site AllPremmy 2.0 (projeto 78320) precisa importar produtos
// do Tiny, mas o OAuth ja esta vivo aqui no CRM. Em vez de refazer o OAuth la
// (o dono teria de autorizar de novo) ou duplicar o token, esta rota entrega o
// refresh_token no mesmo canal de confianca do /internal/credencial.
//
// SEGURANCA:
//   - exige PROBE_KEY identico (segredo que so os backends conhecem)
//   - nunca devolve o access_token de longa duracao, so o refresh (que o
//     destino troca por um access novo e curto)
//   - registra no log
routerAdd('GET', '/backend/v1/internal/tiny-refresh', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  if (!esperado || k !== esperado) throw new ForbiddenError('Sem acesso.')

  let auth = null
  try {
    auth = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
  } catch (_) {
    auth = null
  }
  if (!auth) {
    return e.json(200, { ok: false, motivo: 'tiny_nao_conectado' })
  }

  const refresh = String(auth.getString('refresh_token') || '')
  if (!refresh) {
    return e.json(200, { ok: false, motivo: 'sem_refresh_token' })
  }

  try {
    $app.logger().info('tiny-refresh entregue', 'ip', String(e.realIP || ''))
  } catch (_) {}

  return e.json(200, {
    ok: true,
    refresh_token: refresh,
    expires_at: String(auth.getString('expires_at') || ''),
    aviso: 'Uso interno entre backends. Troque por access_token e nao registre.',
  })
})
