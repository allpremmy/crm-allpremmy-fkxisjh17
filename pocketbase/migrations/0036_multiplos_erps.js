// 0036 — Arquitetura para MULTIPLOS ERPs (missao item 6).
//
// PROBLEMA QUE ISSO RESOLVE: hoje o CRM conhece apenas o Tiny. O campo se
// chama `tiny_id` em products/orders/contacts e o codigo de sync fala tiny em
// toda parte. Se o dono trocar de ERP (Bling, Omie, Tiny novo) ou somar um
// segundo, os 3.417 produtos e 336 pedidos ficariam orfaos.
//
// DESENHO: cada registro passa a saber DE QUAL ERP veio e QUAL e a chave dele
// naquele ERP. O `tiny_id` continua existindo (nada e apagado, nada quebra),
// mas deixa de ser a unica porta:
//
//   erp_source = 'tiny' | 'bling' | 'omie' | 'manual' | ...
//   erp_ref    = a chave do registro NAQUELE erp
//
// Assim dois ERPs podem coexistir: produto do Tiny com tiny_id='123', produto
// do Bling com erp_source='bling' e erp_ref='999'. O dedupe passa a ser por
// (erp_source, erp_ref) em vez de tiny_id.
//
// `erp_connections` guarda uma linha por conexao, com estado e ultima sync.
// Isso permite ao CRM dizer "o Tiny esta saudavel, o Bling esta com token
// vencido" — em vez de falhar em silencio.
migrate(
  (app) => {
    const ADMIN = '@request.auth.id != "" && @request.auth.role = "admin"'

    // ---------------- erp_connections ----------------
    let existe = null
    try {
      existe = app.findCollectionByNameOrId('erp_connections')
    } catch (_) {
      existe = null
    }

    if (!existe) {
      app.save(
        new Collection({
          name: 'erp_connections',
          type: 'base',
          listRule: ADMIN,
          viewRule: ADMIN,
          createRule: ADMIN,
          updateRule: ADMIN,
          deleteRule: ADMIN,
          fields: [
            {
              name: 'erp',
              type: 'select',
              maxSelect: 1,
              required: true,
              values: ['tiny', 'bling', 'omie', 'shopify', 'bagy', 'outro'],
            },
            { name: 'apelido', type: 'text', max: 80 }, // ex.: "Tiny principal"
            {
              name: 'status',
              type: 'select',
              maxSelect: 1,
              values: ['ativo', 'sem_token', 'token_vencido', 'erro', 'desativado'],
            },
            { name: 'principal', type: 'bool' }, // de qual ERP o CRM le primeiro
            { name: 'api_versao', type: 'text', max: 20 },
            { name: 'token_expira_em', type: 'date' },
            { name: 'ultima_sync', type: 'date' },
            { name: 'ultimo_erro', type: 'text', max: 500 },
            { name: 'registros_sincronizados', type: 'number', min: 0 },
            { name: 'observacao', type: 'text', max: 1000 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: ['CREATE UNIQUE INDEX idx_erp_connections_erp ON erp_connections (erp)'],
        }),
      )
    }

    // ---------------- campos genericos nos 3 cadastros ----------------
    const alvos = [
      { col: 'products', legado: 'tiny_id' },
      { col: 'orders', legado: 'tiny_id' },
      { col: 'contacts', legado: 'tiny_id' },
    ]

    for (let i = 0; i < alvos.length; i++) {
      const nome = alvos[i].col
      try {
        const c = app.findCollectionByNameOrId(nome)
        if (!c.fields.getByName('erp_source')) {
          c.fields.add(
            new SelectField({
              name: 'erp_source',
              maxSelect: 1,
              values: ['tiny', 'bling', 'omie', 'shopify', 'bagy', 'manual', 'outro'],
            }),
          )
        }
        if (!c.fields.getByName('erp_ref')) {
          c.fields.add(new TextField({ name: 'erp_ref', max: 40 }))
        }
        app.save(c)

        // indice composto: dedupe correto com mais de um ERP
        const idx = c.indexes || []
        if (idx.join('|').indexOf('idx_' + nome + '_erp') < 0) {
          c.indexes = idx.concat([
            'CREATE INDEX idx_' + nome + '_erp ON ' + nome + ' (erp_source, erp_ref)',
          ])
          app.save(c)
        }
      } catch (err) {
        app.logger().warn('0036 campos erp ' + nome, 'err', String(err).slice(0, 150))
      }
    }

    // ---------------- backfill: o que existe hoje e do Tiny ----------------
    // Sem isso, 3.417 produtos e 336 pedidos ficariam com erp_source vazio e
    // o CRM nao saberia de onde vieram.
    for (let i = 0; i < alvos.length; i++) {
      const nome = alvos[i].col
      let migrados = 0
      try {
        const todos = app.findRecordsByFilter(nome, '', '', 40000, 0)
        for (let j = 0; j < todos.length; j++) {
          const r = todos[j]
          if (r.getString('erp_source')) continue // já migrado
          const tid = r.getString('tiny_id')
          if (tid) {
            r.set('erp_source', 'tiny')
            r.set('erp_ref', tid)
          } else {
            r.set('erp_source', 'manual')
          }
          app.save(r)
          migrados++
        }
      } catch (err) {
        app.logger().warn('0036 backfill ' + nome, 'err', String(err).slice(0, 150))
      }
      try {
        app.logger().info('0036 backfill', nome, String(migrados))
      } catch (_) {}
    }

    // ---------------- registra a conexao Tiny que ja existe ----------------
    try {
      let authRec = null
      try {
        authRec = app.findFirstRecordByFilter('tiny_auth', 'id != ""', {})
      } catch (_) {
        authRec = null
      }
      let jaTem = null
      try {
        jaTem = app.findFirstRecordByFilter('erp_connections', 'erp = "tiny"', {})
      } catch (_) {
        jaTem = null
      }
      if (!jaTem) {
        const col = app.findCollectionByNameOrId('erp_connections')
        const rec = new Record(col)
        rec.set('erp', 'tiny')
        rec.set('apelido', 'Tiny (ERP principal)')
        rec.set('principal', true)
        rec.set('api_versao', 'v3')
        rec.set('status', authRec && authRec.getString('access_token') ? 'ativo' : 'sem_token')
        if (authRec) {
          rec.set('token_expira_em', authRec.getString('expires_at'))
          rec.set('ultima_sync', authRec.getString('last_refresh_at'))
        }
        rec.set(
          'observacao',
          'Conectado via OAuth v3. Sincroniza produtos, estoque, custo, contatos e pedidos.',
        )
        app.save(rec)
      }
    } catch (err) {
      app.logger().warn('0036 conexao tiny', 'err', String(err).slice(0, 150))
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('erp_connections'))
    } catch (_) {}
    ;['products', 'orders', 'contacts'].forEach(function (n) {
      try {
        const c = app.findCollectionByNameOrId(n)
        ;['erp_source', 'erp_ref'].forEach(function (f) {
          try {
            c.fields.removeByName(f)
          } catch (_) {}
        })
        app.save(c)
      } catch (_) {}
    })
  },
)
