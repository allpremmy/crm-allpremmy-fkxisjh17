// Campanhas — missao item 4, padrao Dito CRM.
//
// A logica que separa campanha de disparo em massa: cada campanha nasce de um
// SEGMENTO com motivo. Sem motivo, e spam.
//
// Campanhas implementadas (as 5 que a missao pede):
//   1. aniversario        — precisa do campo de nascimento (avisa se faltar)
//   2. carrinho abandonado — pedido rascunho parado
//   3. primeira compra    — cadastrou/comprou 1x e nao voltou
//   4. nunca voltou       — inativos por segmento RFM
//   5. novidade da categoria — comprou categoria X, chegou produto novo nela
//
// Cada campanha devolve: publico, tamanho, mensagem padrao e amostra de nomes.
// NADA e enviado por esta rota. Ela monta a lista; o envio e do atendimento.
routerAdd('GET', '/backend/v1/crm/campanhas', (e) => {
  const q = e.requestInfo().query || {}
  const k = String(q.k || e.request.header.get('X-Probe-Key') || '')
  const esperado = $secrets.get('PROBE_KEY') || ''
  const porSegredo = esperado && k === esperado
  const porAdmin = e.auth && e.auth.getString('role') === 'admin'
  if (!porSegredo && !porAdmin) throw new ForbiddenError('Sem acesso.')

  const contatos = $app.findRecordsByFilter('contacts', '', '', 15000, 0)
  const hoje = new Date()

  // indice de quem tem telefone (campanha por WhatsApp exige)
  const elegivel = function (c) {
    const fone = c.getString('phone') || c.getString('celular')
    if (!fone) return false
    const nome = String(c.getString('name') || '').toLowerCase()
    // fora: interno, fornecedor, nome vazio
    if (nome === 'cliente' || nome.indexOf('estoque') >= 0) return false
    if (nome.indexOf('fornecedor') >= 0 || nome.indexOf('representa') >= 0) return false
    const semMarca = nome.replace(/allpremmy|all premmy/g, '').trim()
    if (nome.indexOf('allpremmy') >= 0 && semMarca.split(/\s+/).filter(Boolean).length < 2)
      return false
    return true
  }

  const campanhas = []
  const addCampanha = function (id, nome, descricao, lista, mensagemFn, motivoAusencia) {
    const amostra = []
    for (let i = 0; i < lista.length && amostra.length < 6; i++) {
      const c = lista[i]
      const primeiro = String(c.getString('name') || '').split(' ')[0]
      amostra.push({
        nome: String(c.getString('name') || '').slice(0, 40),
        telefone: c.getString('phone') || c.getString('celular'),
        mensagem: mensagemFn(primeiro),
      })
    }
    campanhas.push({
      id: id,
      nome: nome,
      descricao: descricao,
      publico: lista.length,
      disponivel: lista.length > 0,
      motivo_ausencia: lista.length ? '' : motivoAusencia || '',
      mensagem_padrao: lista.length ? mensagemFn('{nome}') : '',
      amostra: amostra,
    })
    return lista.length
  }

  // ---- 1. aniversario ----
  const aniversariantes = []
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (!elegivel(c)) continue
    const nasc = String(c.getString('nascimento') || c.getString('birthday') || '')
    if (!nasc) continue
    const d = nasc.slice(8, 10)
    const m = nasc.slice(5, 7)
    const hojeDia = String(hoje.getDate()).padStart(2, '0')
    const hojeMes = String(hoje.getMonth() + 1).padStart(2, '0')
    if (d === hojeDia && m === hojeMes) aniversariantes.push(c)
  }
  addCampanha(
    'aniversario',
    'Aniversário do cliente',
    'Quem faz aniversário hoje — mensagem curta, sem oferta obrigatória',
    aniversariantes,
    function (n) {
      return (
        'Oi ' +
        n +
        '! Aqui é a AllPremmy. Passando para te desejar feliz aniversário! ' +
        'Se quiser passar na loja essa semana, temos uma condição especial te esperando.'
      )
    },
    'Nenhum contato tem data de nascimento cadastrada. É o campo que falta para esta campanha existir.',
  )

  // ---- 2. carrinho abandonado (pedido rascunho) ----
  let rascunhos = []
  try {
    rascunhos = $app.findRecordsByFilter('orders', '', '-placed_at', 5000, 0)
  } catch (_) {}
  const porContatoRascunho = {}
  for (let i = 0; i < rascunhos.length; i++) {
    const o = rascunhos[i]
    if (o.getString('status') !== 'rascunho') continue
    const cid = o.getString('contact')
    if (!cid) continue
    if (!porContatoRascunho[cid]) porContatoRascunho[cid] = []
    porContatoRascunho[cid].push(o)
  }
  const listaCarrinho = []
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (!elegivel(c)) continue
    if (porContatoRascunho[c.id]) listaCarrinho.push(c)
  }
  addCampanha(
    'carrinho',
    'Carrinho / pedido não finalizado',
    'Começou o pedido e não concluiu — o retorno mais alto de todos',
    listaCarrinho,
    function (n) {
      return (
        'Oi ' +
        n +
        '! Aqui é a AllPremmy. Vi que você começou um pedido com a gente e não finalizou. ' +
        'A peça ainda está reservada — quer que eu te ajude a fechar?'
      )
    },
    'Nenhum pedido em rascunho no CRM.',
  )

  // ---- 3. primeira compra (1 compra, mais de 30 dias) ----
  const primeira = []
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (!elegivel(c)) continue
    const qtd = c.getInt('qtd_compras') || 0
    const dias = c.getInt('dias_sem_comprar') || 0
    if (qtd === 1 && dias > 30) primeira.push(c)
  }
  addCampanha(
    'primeira_compra',
    'Comprou uma vez e não voltou',
    'O maior grupo da base: conhece a loja, mas nunca repetiu',
    primeira,
    function (n) {
      return (
        'Oi ' +
        n +
        '! Aqui é a AllPremmy. Você comprou com a gente uma vez e eu queria saber ' +
        'se ficou tudo certo com a peça. Chegou novidade essa semana — quer que eu te mande fotos?'
      )
    },
    'Nenhum cliente com exatamente 1 compra há mais de 30 dias.',
  )

  // ---- 4. nunca voltou (hibernando / perdido) ----
  const perdidos = []
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (!elegivel(c)) continue
    const seg = c.getString('rfm_segmento')
    if (seg === 'hibernando' || seg === 'perdido') perdidos.push(c)
  }
  addCampanha(
    'nunca_voltou',
    'Cliente que sumiu',
    'Comprou no passado e não aparece há muito tempo',
    perdidos,
    function (n) {
      return (
        'Oi ' +
        n +
        '! Aqui é a AllPremmy. Faz um tempo que você não aparece por aqui. ' +
        'Chegaram peças novas e o Pix está com desconto — quer ver o que entrou?'
      )
    },
    'Nenhum cliente marcado como hibernando ou perdido no RFM.',
  )

  // ---- 5. novidade da categoria que ele já compra ----
  // usa categorias_compradas do contato (preenchido no recalculo)
  const porCategoria = {}
  for (let i = 0; i < contatos.length; i++) {
    const c = contatos[i]
    if (!elegivel(c)) continue
    const cats = String(c.getString('categorias_compradas') || '')
    if (!cats) continue
    const lista = cats.split(',')
    for (let j = 0; j < lista.length; j++) {
      const cat = lista[j].trim()
      if (!cat) continue
      if (!porCategoria[cat]) porCategoria[cat] = []
      porCategoria[cat].push(c)
    }
  }
  for (const cat in porCategoria) {
    const lista = porCategoria[cat]
    addCampanha(
      'novidade_' + cat,
      'Novidade em ' + cat + ' (já compra)',
      'Clientes que já compraram ' +
        cat +
        ' — o público mais quente para lançamento dessa categoria',
      lista,
      function (n) {
        return (
          'Oi ' +
          n +
          '! Aqui é a AllPremmy. Chegou peça nova em ' +
          cat +
          ', justamente a linha que você já comprou com a gente. Quer que eu te mande as fotos primeiro?'
        )
      },
      '',
    )
  }

  // ordem: maior publico primeiro
  campanhas.sort(function (a, b) {
    return b.publico - a.publico
  })

  let totalElegivel = 0
  for (let i = 0; i < contatos.length; i++) if (elegivel(contatos[i])) totalElegivel++

  return e.json(200, {
    base: {
      contatos_total: contatos.length,
      elegiveis_whatsapp: totalElegivel,
      fora: contatos.length - totalElegivel,
    },
    campanhas: campanhas,
    observacao:
      'Esta rota monta a lista. NADA e enviado por aqui: o envio e feito pelo atendimento, e cada campanha precisa de aprovacao do dono antes do primeiro disparo.',
  })
})
