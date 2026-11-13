// GET /backend/v1/tiny/fin-probe — LEITURA do financeiro do Tiny (autorizada pelo dono em 13/11/2026).
// Somente GET em /contas-receber e /contas-pagar. Nao escreve no Tiny nem no CRM.
routerAdd(
  'GET',
  '/backend/v1/tiny/fin-probe',
  (e) => {
    if (!e.auth) throw new ForbiddenError('Faca login.')
    if (e.auth.getString('role') !== 'admin') {
      throw new ForbiddenError('So administrador.')
    }

    let authRec = null
    try {
      authRec = $app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
    } catch (_) {
      authRec = null
    }
    if (!authRec || !authRec.getString('access_token')) {
      return e.json(200, {
        etapa: 'sem_conexao',
        erro: 'Tiny nao autorizado. Abra Integracoes e clique em Conectar Tiny.',
      })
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
        if (!rd) {
          try {
            rd = JSON.parse(new TextDecoder('utf-8').decode(r.body))
          } catch (_) {
            rd = null
          }
        }
        if (!rd || !rd.access_token) {
          return e.json(200, {
            etapa: 'refresh_falhou',
            erro: rd && rd.error_description ? String(rd.error_description) : 'nao renovou',
          })
        }
        token = String(rd.access_token)
        const exp2 = parseInt(rd.expires_in, 10) || 14400
        authRec.set('access_token', token.slice(0, 4000))
        if (rd.refresh_token) authRec.set('refresh_token', String(rd.refresh_token).slice(0, 4000))
        authRec.set(
          'expires_at',
          new DateTime(new Date(Date.now() + (exp2 - 120) * 1000).toISOString()).string(),
        )
        $app.save(authRec)
      } catch (err) {
        return e.json(200, { etapa: 'refresh_erro', erro: String(err) })
      }
    }

    const ler = function (caminho) {
      const res = $http.send({
        url: 'https://api.tiny.com.br/public-api/v3' + caminho,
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
      return { status: res.statusCode, d: d }
    }

    const resumir = function (r) {
      if (r.status !== 200) {
        return {
          http: r.status,
          erro:
            r.d && (r.d.mensagem || r.d.message || r.d.error_description)
              ? String(r.d.mensagem || r.d.message || r.d.error_description).slice(0, 300)
              : 'HTTP ' + r.status,
        }
      }
      let itens = null
      let formato = 'outro'
      if (r.d && Array.isArray(r.d.itens)) {
        itens = r.d.itens
        formato = 'itens[]'
      } else if (Array.isArray(r.d)) {
        itens = r.d
        formato = 'array'
      } else if (r.d && (r.d.id || r.d.situacao)) {
        itens = [r.d]
        formato = 'objeto_unico'
      }

      let somaValor = 0
      let somaSaldo = 0
      let venc = 0
      let vencValor = 0
      const sit = {}
      const hoje = new Date().toISOString().slice(0, 10)

      if (itens) {
        for (let i = 0; i < itens.length; i++) {
          const it = itens[i]
          const s = String(it.situacao || it.status || 'sem')
          sit[s] = (sit[s] || 0) + 1
          const v1 = Number(it.valor)
          const v2 = Number(it.saldo)
          if (!isNaN(v1)) somaValor += v1
          if (!isNaN(v2)) somaSaldo += v2
          const dv = String(it.dataVencimento || it.vencimento || '').slice(0, 10)
          const emAberto = s !== 'recebido' && s !== 'pago' && s !== 'cancelado'
          if (dv && dv < hoje && emAberto) {
            venc++
            const s2 = isNaN(v2) ? v1 : v2
            if (!isNaN(s2)) vencValor += s2
          }
        }
      }

      return {
        http: r.status,
        formato: formato,
        qtd: itens ? itens.length : 0,
        tem_paginacao: !!(r.d && r.d.paginacao),
        total_declarado: r.d && r.d.paginacao ? r.d.paginacao.total : null,
        campos: itens && itens.length ? Object.keys(itens[0]) : [],
        soma_valor: Math.round(somaValor * 100) / 100,
        soma_saldo: Math.round(somaSaldo * 100) / 100,
        vencidos_qtd: venc,
        vencidos_valor: Math.round(vencValor * 100) / 100,
        por_situacao: sit,
      }
    }

    const receber = resumir(ler('/contas-receber?limit=100'))
    const pagar = resumir(ler('/contas-pagar?limit=100'))

    try {
      $app
        .logger()
        .info(
          'tiny fin probe',
          'recv_http',
          String(receber.http),
          'recv_qtd',
          String(receber.qtd || 0),
          'recv_fmt',
          String(receber.formato || ''),
          'pagar_http',
          String(pagar.http),
          'pagar_qtd',
          String(pagar.qtd || 0),
          'pagar_fmt',
          String(pagar.formato || ''),
          'recv_saldo',
          String(receber.soma_saldo || 0),
          'pagar_saldo',
          String(pagar.soma_saldo || 0),
        )
    } catch (_) {}

    return e.json(200, {
      etapa: 'ok',
      contas_receber: receber,
      contas_pagar: pagar,
    })
  },
  $apis.requireAuth(),
)
