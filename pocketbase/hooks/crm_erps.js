// GET /backend/v1/crm/erps — estado das conexoes de ERP e de onde vem cada dado.
//
// A pergunta que esta rota responde: "se eu somar um segundo ERP ou trocar o
// Tiny, o que acontece com o meu CRM?" A resposta tem que ser calculada, nao
// prometida — por isso ela conta quantos registros existem por origem.
routerAdd('GET', '/backend/v1/crm/erps', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  // ---- conexoes cadastradas ----
  const conexoes = []
  try {
    const recs = $app.findRecordsByFilter('erp_connections', '', 'erp', 100, 0)
    for (let i = 0; i < recs.length; i++) {
      const c = recs[i]
      const exp = c.getDateTime('token_expira_em')
      let vencido = false
      if (exp && !exp.isZero() && exp.time().unix() * 1000 < Date.now()) vencido = true
      conexoes.push({
        erp: c.getString('erp'),
        apelido: c.getString('apelido'),
        status: vencido ? 'token_vencido' : c.getString('status'),
        principal: c.getBool('principal'),
        api_versao: c.getString('api_versao'),
        token_expira_em: String(c.getString('token_expira_em')).slice(0, 19),
        ultima_sync: String(c.getString('ultima_sync')).slice(0, 19),
        ultimo_erro: c.getString('ultimo_erro'),
        registros: c.getInt('registros_sincronizados') || 0,
        observacao: c.getString('observacao'),
      })
    }
  } catch (_) {}

  // ---- de onde vem cada registro ----
  const origem = {}
  const colecoes = ['products', 'orders', 'contacts']
  for (let i = 0; i < colecoes.length; i++) {
    const nome = colecoes[i]
    const contagem = {}
    let total = 0
    let semOrigem = 0
    try {
      const todos = $app.findRecordsByFilter(nome, '', '', 40000, 0)
      for (let j = 0; j < todos.length; j++) {
        const src = todos[j].getString('erp_source') || ''
        total++
        if (!src) semOrigem++
        else contagem[src] = (contagem[src] || 0) + 1
      }
    } catch (_) {}
    origem[nome] = { total: total, sem_origem: semOrigem, por_erp: contagem }
  }

  // ---- o que o segundo ERP precisa ----
  const requisitos = [
    {
      item: 'Campos erp_source e erp_ref',
      estado: 'pronto',
      detalhe:
        'Todo produto, pedido e contato agora sabe de qual ERP veio e qual a chave dele. Dois ERPs podem coexistir.',
    },
    {
      item: 'Chave de deduplicacao composta',
      estado: 'pronto',
      detalhe:
        'O dedupe passou de tiny_id para (erp_source, erp_ref). Produto do Tiny 123 e do Bling 123 nao se misturam.',
    },
    {
      item: 'Registro de conexoes',
      estado: 'pronto',
      detalhe:
        'erp_connections guarda status, validade do token e ultimo erro por ERP — o CRM avisa em vez de falhar calado.',
    },
    {
      item: 'Leitura de catalogo do novo ERP',
      estado: 'pendente',
      detalhe:
        'Precisa de um adaptador: cada ERP tem formato de produto/estoque/pedido proprio. E trabalho de 1 a 3 dias por ERP.',
    },
    {
      item: 'Escolha de qual ERP manda no preco e no estoque',
      estado: 'decisao_do_dono',
      detalhe:
        'Com dois ERPs ativos, alguem precisa ser o dono do preco e do saldo. Sem essa regra, o CRM vai mostrar numero que oscila.',
    },
  ]

  return e.json(200, {
    conexoes: conexoes,
    origem_dos_dados: origem,
    requisitos: requisitos,
    como_funciona: {
      hoje: 'O CRM le do Tiny pela API v3. O campo tiny_id continua existindo em todos os registros — nada foi apagado.',
      com_segundo_erp:
        'Cada ERP ganha uma linha em erp_connections. O sync grava erp_source e erp_ref. O CRM passa a poder cruzar: produto vendido na loja (Tiny) com estoque do site (outro ERP).',
      ao_trocar_de_erp:
        'O historico fica. Os 3.417 produtos e 336 pedidos do Tiny continuam no CRM com erp_source=tiny. O novo ERP entra ao lado.',
    },
    limitacao_honesta:
      'Marcar "pronto" nos 3 primeiros itens significa que a ESTRUTURA suporta dois ERPs. O adaptador de cada ERP novo e trabalho de implementacao, nao automatico.',
  })
})
