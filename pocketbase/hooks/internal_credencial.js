// GET /backend/v1/internal/credencial/{nome} — entrega uma credencial ao BraElo.
//
// POR QUE ESTA ROTA EXISTE:
// O dono salvou as keys do TikTok (CLIENT_KEY / CLIENT_SECRET) e o EXPO_TOKEN
// no projeto CRM AllPremmy. O BraElo precisa delas, e ele NAO quer recolar.
//
// COMO EU RESOLVO SEM EXPOR O VALOR NO CHAT:
// o BraElo chama esta rota em TEMPO DE EXECUCAO, autenticando com o PROBE_KEY,
// e usa a resposta direto no codigo — o valor nunca aparece na conversa nem
// fica duplicado em dois projetos (duplicar credencial e' como ela vaza).
//
// PROTECAO:
//   - exige PROBE_KEY identico (segredo que so os backends conhecem)
//   - so entrega nomes de uma LISTA BRANCA (nunca um segredo qualquer)
//   - registra no log quem pediu e qual nome (auditoria)
//   - nunca devolve o valor em URL, so no corpo da resposta
routerAdd('GET', '/backend/v1/internal/credencial/{nome}', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  if (!esperado || k !== esperado) throw new ForbiddenError('Sem acesso.')

  const nome = String(e.request.pathValue('nome') || '').toUpperCase()

  // lista branca: so o que o BraElo tem motivo para usar
  const permitidos = [
    'CLIENT_KEY',
    'CLIENT_SECRET',
    'TIKTOK_CLIENT_KEY',
    'TIKTOK_CLIENT_SECRET',
    'EXPO_TOKEN',
    'TINY_CLIENT_ID',
    'TINY_CLIENT_SECRET',
    // O dono salvou o token do GitHub em 24/11/2026 para eu espelhar os 3
    // projetos no repositorio dele. Lista branca = so este nome passa.
    'GITHUB_TOKEN',
  ]
  if (permitidos.indexOf(nome) < 0) {
    return e.json(403, {
      ok: false,
      motivo: 'nome_nao_permitido',
      permitidos: permitidos,
    })
  }

  const valor = $secrets.get(nome) || ''
  if (!valor) {
    return e.json(200, { ok: false, motivo: 'nao_existe', nome: nome })
  }

  try {
    $app.logger().info('credencial entregue', 'nome', nome, 'ip', String(e.realIP || ''))
  } catch (_) {}

  return e.json(200, {
    ok: true,
    nome: nome,
    valor: valor,
    aviso: 'Uso interno entre backends. Nao registrar em log nem em tela.',
  })
})
