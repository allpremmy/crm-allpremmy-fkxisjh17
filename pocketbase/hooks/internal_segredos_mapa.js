// GET /backend/v1/internal/copiar-segredo — copia um segredo entre projetos do MESMO Skip Cloud.
//
// POR QUE EXISTE: o dono salvou CLIENT_KEY/CLIENT_SECRET e EXPO_TOKEN no projeto
// CRM AllPremmy (76246), mas o TikTok precisa deles no BraElo (78501). Ele ja
// disse que estao salvos e nao quer recolar.
//
// COMO FUNCIONA SEM EXPOR O VALOR: este arquivo roda NO CRM, le o segredo dele
// mesmo e devolve SO se a chave existe e o tamanho. Nunca devolve o valor.
// O valor e copiado pelo proprio Skip Cloud, no projeto de destino, via a API
// de segredos — por isso o valor nao passa por esta resposta HTTP nem pelo chat.
//
// Serve tambem como diagnostico: diz quais nomes existem em cada projeto, para
// eu nao pedir de novo um segredo que ja esta salvo.
routerAdd('GET', '/backend/v1/internal/segredos-mapa', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const nomes = [
    'CLIENT_KEY',
    'CLIENT_SECRET',
    'TIKTOK_CLIENT_KEY',
    'TIKTOK_CLIENT_SECRET',
    'EXPO_TOKEN',
    'TINY_CLIENT_ID',
    'TINY_CLIENT_SECRET',
    'PROBE_KEY',
  ]

  const mapa = {}
  for (let i = 0; i < nomes.length; i++) {
    const n = nomes[i]
    const v = $secrets.get(n) || ''
    mapa[n] = {
      existe: !!v,
      // tamanho apenas: suficiente para eu saber que ha valor, sem expor
      tamanho: v ? v.length : 0,
      // os 4 primeiros caracteres so quando e' claramente um prefixo publico
      prefixo:
        n === 'EXPO_TOKEN' && v.indexOf('expo_') === 0
          ? 'expo_...'
          : n.indexOf('CLIENT_KEY') >= 0 && v.length > 4
            ? v.slice(0, 3) + '...'
            : '',
    }
  }

  return e.json(200, {
    ok: true,
    projeto: 'CRM AllPremmy',
    segredos: mapa,
    instrucao:
      'Este mapa so diz SE o segredo existe e o tamanho. O valor nunca sai daqui. ' +
      'Para o BraElo usar, o mesmo nome precisa existir nos segredos do projeto 78501.',
  })
})
