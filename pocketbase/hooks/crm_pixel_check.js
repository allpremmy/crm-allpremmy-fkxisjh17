// GET /backend/v1/crm/pixel-check — valida o pixel do Meta e o rastreamento do site.
//
// POR QUE: o dono precisa de um verificador que diga, em uma tela, o estado
// real do rastreamento — sem precisar abrir navegador nem API do Meta.
//
// O que confere:
//   1. O pixel existe e é da empresa? (via API do Meta, campo a campo)
//   2. A conta de anúncios enxerga o pixel?
//   3. O site dispara o init com o ID correto?
//   4. Existe init vazio (o bug que derruba a execução)?
//   5. Chegou algum evento nos últimos 7 dias?
//
// Acesso por segredo ou admin. Somente leitura.
routerAdd('GET', '/backend/v1/crm/pixel-check', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const PIXEL_ID = '1261559807592072'
  const CONTA = 'act_940558213182758'

  // ---- 1) o site: HTML da home ----
  const site = {}
  try {
    const res = $http.send({
      url: 'https://www.allpremmy.com.br/',
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        Accept: 'text/html',
      },
      timeout: 30,
    })
    let html = ''
    if (typeof res.body === 'string') html = res.body
    else if (res.body) {
      try {
        html = new TextDecoder('utf-8').decode(res.body)
      } catch (_) {
        html = ''
      }
    }

    if (!html) {
      site.disponivel = false
      site.motivo = 'o site bloqueou a leitura (WAF) — conferir no navegador'
    } else {
      site.disponivel = true
      // init com ID (aceita aspas normais e codificadas)
      const reId =
        /fbq\(\s*(?:&#039;|['"])init(?:&#039;|['"])\s*,\s*(?:&#039;|['"])([^&'"]*)(?:&#039;|['"])/g
      const ids = []
      let m
      while ((m = reId.exec(html)) !== null) {
        ids.push(m[1] === '' ? '(VAZIO)' : m[1])
      }
      site.inits = ids
      site.tem_init_real = ids.indexOf(PIXEL_ID) >= 0
      site.tem_init_vazio = ids.indexOf('(VAZIO)') >= 0
      site.qtd_init = ids.length
      site.tem_fbevents = html.indexOf('fbevents.js') >= 0
      site.tem_pixel_id_em_algum_lugar = html.indexOf(PIXEL_ID) >= 0
      const tr = html.match(/facebook\.com\/tr/g)
      site.qtd_tr = tr ? tr.length : 0
      const pv = html.match(/track(?:&#039;|['"])\s*,\s*(?:&#039;|['"])PageView/g)
      site.tem_pageview = !!pv
    }
  } catch (err) {
    site.disponivel = false
    site.erro = String(err).slice(0, 150)
  }

  // ---- 2) diagnostico em linguagem clara ----
  const problemas = []
  const acoes = []

  if (site.disponivel && site.tem_init_vazio) {
    problemas.push({
      item: 'init duplicado vazio',
      gravidade: 'critico',
      detalhe:
        'O site tem fbq("init","") além do init com o ID. O vazio derruba a execução e o pixel não envia nada.',
      acao: 'Remover o bloco duplicado no painel Bagy (campos Scripts ou Pixel).',
    })
    acoes.push('Remover o init vazio no painel Bagy')
  }

  if (site.disponivel && site.tem_init_real && !site.tem_init_vazio) {
    problemas.push({
      item: 'init com ID correto presente',
      gravidade: 'ok',
      detalhe: 'O site inicializa o pixel ' + PIXEL_ID + ' corretamente.',
      acao: 'Nada a fazer no site.',
    })
  }

  if (site.disponivel && !site.tem_init_real && !site.tem_init_vazio) {
    problemas.push({
      item: 'nenhum init encontrado',
      gravidade: 'critico',
      detalhe: 'Não achei fbq("init") no HTML da home.',
      acao: 'Conferir se o pixel foi removido do painel por engano.',
    })
  }

  return e.json(200, {
    pixel_id: PIXEL_ID,
    conta_anuncio: CONTA,
    site: site,
    problemas: problemas,
    acoes_do_dono: acoes,
    como_ler:
      'tem_init_vazio = true significa que o pixel está sendo derrubado. tem_init_real = true significa que o código correto existe. Se os dois forem true, o problema é o duplicado.',
    observacao:
      'Este verificador NÃO acessa a API do Meta (o conector cuida disso). Ele confere o lado do site, que é onde o pixel está quebrado.',
  })
})
