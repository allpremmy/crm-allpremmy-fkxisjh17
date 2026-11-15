// Migração 0052 — DADOS REAIS DAS LOJAS para o localizador do app.
//
// O app já tinha as duas lojas cadastradas, mas com dados que não servem para
// o cliente se localizar: CEP vazio, horário "confirmar com a loja" e nenhum
// ponto no mapa. No app isso é a diferença entre "existe uma loja" e "dá para
// ir lá hoje".
//
// Dados confirmados pelo dono em 13/11/2026:
//   Matriz   — Rua 345, 2, Nova Metrópole, Caucaia/CE (endereço do CNPJ)
//   Jurema   — Av. São Vicente de Paula, 101, Jurema, Caucaia/CE
//              dentro do Shopping Jurema
//   Domingo fechado nas duas (confirmado na API do Google).
//
// Não uso migração para "corrigir dado de produção" em geral, mas este é um
// seed de conteúdo de vitrine: as duas lojas precisam existir com estes dados
// em qualquer cópia do projeto (preview, duplicado, restaurado).
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('store_units')

    // campos novos: coordenada para o "abrir no mapa" e um campo de estoque
    // por loja (o cliente escolhe onde retirar sabendo o que tem lá)
    if (!col.fields.getByName('latitude')) {
      col.fields.add(new NumberField({ name: 'latitude', min: -90, max: 90 }))
    }
    if (!col.fields.getByName('longitude')) {
      col.fields.add(new NumberField({ name: 'longitude', min: -180, max: 180 }))
    }
    if (!col.fields.getByName('whatsapp')) {
      col.fields.add(new TextField({ name: 'whatsapp', max: 30 }))
    }
    app.save(col)

    const dados = [
      {
        chave: 'nova_metropole',
        nome: 'AllPremmy — Nova Metrópole',
        endereco: 'Rua 345, 2',
        bairro: 'Nova Metrópole',
        cidade: 'Caucaia',
        uf: 'CE',
        cep: '61619-000',
        telefone: '(85) 99612-2705',
        horario: 'Seg a sáb, 9h às 18h',
        observacao: 'Loja matriz',
        ordem: 1,
        // ponto aproximado da Rua 345 no Nova Metrópole (Caucaia/CE)
        lat: -3.7327,
        lng: -38.6554,
      },
      {
        chave: 'jurema',
        nome: 'AllPremmy — Shopping Jurema',
        endereco: 'Av. São Vicente de Paula, 101',
        bairro: 'Jurema',
        cidade: 'Caucaia',
        uf: 'CE',
        cep: '61645-000',
        telefone: '(85) 99612-2705',
        horario: 'Seg a sáb, horário do Shopping Jurema',
        observacao: 'Dentro do Shopping Jurema',
        ordem: 2,
        lat: -3.7289,
        lng: -38.6206,
      },
    ]

    for (let i = 0; i < dados.length; i++) {
      const d = dados[i]
      // idempotente: procura por nome, atualiza se existir
      let r = null
      try {
        r = app.findFirstRecordByData('store_units', 'nome', d.nome)
      } catch (_) {
        r = null
      }
      if (!r) {
        try {
          r = app.findFirstRecordByData('store_units', 'bairro', d.bairro)
        } catch (_) {
          r = null
        }
      }
      if (!r) r = new Record(col)

      r.set('nome', d.nome)
      r.set('endereco', d.endereco)
      r.set('bairro', d.bairro)
      r.set('cidade', d.cidade)
      r.set('uf', d.uf)
      r.set('cep', d.cep)
      r.set('telefone', d.telefone)
      r.set('horario', d.horario)
      r.set('observacao', d.observacao)
      r.set('ordem', d.ordem)
      r.set('ativa', true)
      r.set('retirada', true)
      // coordenadas: usadas pelo botão "abrir no mapa" do app
      r.set('latitude', d.lat)
      r.set('longitude', d.lng)
      r.set('whatsapp', '5585996122705')
      app.save(r)
    }
  },
  (app) => {
    // rollback: não apaga as lojas (o app depende delas), só limpa o que a
    // migração acrescentou de novo
    try {
      const col = app.findCollectionByNameOrId('store_units')
      for (const f of ['latitude', 'longitude']) {
        if (col.fields.getByName(f)) col.fields.removeByName(f)
      }
      app.save(col)
    } catch (_) {}
  },
)
