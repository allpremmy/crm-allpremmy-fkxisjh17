// GET /backend/v1/tiny/fin-lista — lista TITULO POR TITULO de contas a pagar
// ou a receber (autorizado pelo dono em 13/11/2026, somente leitura).
//
// Parametros (query):
//   tipo    = "pagar" | "receber"   (default: pagar)
//   situacao= filtro opcional do Tiny (aberto, pago, vencido...)
//   de      = dataInicialVencimento (YYYY-MM-DD) opcional
//   ate     = dataFinalVencimento   (YYYY-MM-DD) opcional
//   offset  = deslocamento (default 0)
//
// Nao escreve no Tiny nem no CRM. Nao grava nada no banco.
// Devolve os campos de cada titulo que existem de verdade na resposta do Tiny,
// para o dono conferir um por um junto comigo.
routerAdd(
  'GET',
  '/backend/v1/tiny/fin-lista',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('So administrador.')
    }

    const q = e.requestInfo().query || {}
    const tipo = String(q.tipo || 'pagar') === 'receber' ? 'receber' : 'pagar'
    const offset = parseInt(q.offset, 10) || 0
    const base = tipo === 'pagar' ? '/contas-pagar' : '/contas-receber'

    // ---- token ----
    let authRec = null
    try {
      authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
    } catch (_) {
      authRec = null
    }
    if (!authRec || !authRec.getString('access_token')) {
      return e.json(200, { etapa: 'sem_conexao', itens: [] })
    }

    const clientId = $secrets.get('TINY_CLIENT_ID') || ''
    const clientSecret = $secrets.get('TINY_CLIENT_SECRET') || ''
    let token = authRec.getString('access_token')

    const exp = authRec.getDateTime('expires_at')
    if (exp && !exp.isZero() && exp.unix() * 1000 < Date.now() + 120000) {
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
        if (!rd) rd = JSON.parse(new TextDecoder('utf-8').decode(r.body))
        if (rd && rd.access_token) {
          token = String(rd.access_token)
          const exp2 = parseInt(rd.expires_in, 10) || 14400
          authRec.set('access_token', token.slice(0, 4000))
          if (rd.refresh_token)
            authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
          authRec.set(
            'expires_at',
            new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
          )
          $app.save(authRec)
        }
      } catch (_) {}
    }

    // ---- monta a query do Tiny ----
    const partes = ['limit=100', 'offset=' + offset]
    if (q.situacao) partes.push('situacao=' + encodeURIComponent(String(q.situacao)))
    if (q.de) partes.push('dataInicialVencimento=' + encodeURIComponent(String(q.de)))
    if (q.ate) partes.push('dataFinalVencimento=' + encodeURIComponent(String(q.ate)))

    const res = $http.send({
      url: 'https://api.tiny.com.br/public-api/v3' + base + '?' + partes.join('&'),
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      timeout: 60,
    })

    let d = res.json
    if (!d) {
      try {
        d = JSON.parse(new TextDecoder('utf-8').decode(res.body))
      } catch (_) {
        d = null
      }
    }

    if (res.statusCode !== 200) {
      return e.json(200, {
        etapa: 'erro_tiny',
        http: res.statusCode,
        erro:
          d && (d.mensagem || d.message || d.error_description)
            ? String(d.mensagem || d.message || d.error_description).slice(0, 300)
            : 'HTTP ' + res.statusCode,
        itens: [],
      })
    }

    // ---- normaliza a lista (a doc declara formatos diferentes nos dois lados) ----
    let bruto = []
    if (d && Array.isArray(d.itens)) bruto = d.itens
    else if (Array.isArray(d)) bruto = d
    else if (d && (d.id || d.situacao)) bruto = [d]

    const hoje = new Date().toISOString().slice(0, 10)

    const itens = []
    for (let i = 0; i < bruto.length; i++) {
      const it = bruto[i]
      const venc = String(it.dataVencimento || it.vencimento || '').slice(0, 10)
      const sit = String(it.situacao || it.status || '')
      const valor = Number(it.valor)
      const saldo = it.saldo !== undefined && it.saldo !== null ? Number(it.saldo) : valor

      // dias em atraso: so faz sentido se venceu e nao esta quitado
      let diasAtraso = 0
      const quitado = sit === 'recebido' || sit === 'pago' || sit === 'cancelado'
      if (venc && venc < hoje && !quitado) {
        const a = new Date(venc + 'T00:00:00')
        const b = new Date(hoje + 'T00:00:00')
        diasAtraso = Math.max(0, Math.round((b.getTime() - a.getTime()) / 86400000))
      }

      itens.push({
        id: it.id ? String(it.id) : '',
        numero_documento: String(it.numeroDocumento || it.numero || ''),
        // o "cliente" no contas-pagar e o fornecedor
        nome: String(
          it.nomeCliente ||
            it.cliente ||
            (it.contato && it.contato.nome) ||
            (it.fornecedor && it.fornecedor.nome) ||
            it.historico ||
            '',
        ).slice(0, 120),
        descricao: String(it.historico || it.descricao || '').slice(0, 200),
        categoria:
          it.categoria && (it.categoria.descricao || it.categoria.nome)
            ? String(it.categoria.descricao || it.categoria.nome).slice(0, 80)
            : '',
        data: String(it.data || it.dataEmissao || '').slice(0, 10),
        vencimento: venc,
        competencia: String(it.dataCompetencia || '').slice(0, 10),
        situacao: sit,
        valor: isNaN(valor) ? 0 : Math.round(valor * 100) / 100,
        saldo: isNaN(saldo) ? 0 : Math.round(saldo * 100) / 100,
        dias_atraso: diasAtraso,
        quitado: quitado,
      })
    }

    // ordena: atrasado primeiro (mais dias), depois vencimento mais proximo
    itens.sort(function (a, b) {
      if (a.dias_atraso !== b.dias_atraso) return b.dias_atraso - a.dias_atraso
      return String(a.vencimento) < String(b.vencimento) ? -1 : 1
    })

    return e.json(200, {
      etapa: 'ok',
      tipo: tipo,
      offset: offset,
      quantidade: itens.length,
      tem_paginacao: !!(d && d.paginacao),
      total_declarado: d && d.paginacao ? d.paginacao.total : null,
      itens: itens,
    })
  },
  $apis.requireAuth(),
)
