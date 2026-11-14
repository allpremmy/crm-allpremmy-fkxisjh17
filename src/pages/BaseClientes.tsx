import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, RefreshCw, UserPlus } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { brl, CONTACT_TIPO, RFM_SEGMENTS, chipOf, labelOf } from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Empty, KpiCard, PageTitle, Pill, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type BaseResp = {
  base: {
    total: number
    por_tipo: Record<string, number>
    com_telefone: number
    sem_telefone: number
    sem_nome: number
    com_email: number
    com_documento: number
    pausados: number
    comprou_perfume: number
  }
  vendas: {
    pedidos: number
    pedidos_balcao: number
    receita: number
    ticket_medio: number
    compradores: number
    recompradores: number
    taxa_recompra: number
  }
  rfm: Record<string, number>
  recuperaveis: number
  recuperaveis_validos: number
  fila_recuperacao: {
    id: string
    name: string
    phone: string
    phone_digits: string
    valido: boolean
    comprou: boolean
  }[]
  acoes: { prioridade: number; titulo: string; detalhe: string; tela: string; rota: string }[]
}

export default function BaseClientes() {
  const { isAdmin } = useAuth()
  const [data, setData] = useState<BaseResp | null>(null)
  const [erro, setErro] = useState('')
  const [loading, setLoading] = useState(true)
  const [salvando, setSalvando] = useState('')
  const [nomes, setNomes] = useState<Record<string, string>>({})
  const [tipos, setTipos] = useState<Record<string, string>>({})

  async function carregar() {
    setLoading(true)
    setErro('')
    try {
      const r = await fetch(`${pb.baseURL.replace(/\/$/, '')}/backend/v1/crm/base`, {
        headers: { Authorization: `Bearer ${pb.authStore.token}` },
      })
      if (!r.ok) throw new Error('Não foi possível carregar o painel da base.')
      setData(await r.json())
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function salvarNome(item: { id: string; name: string }) {
    const nome = (nomes[item.id] || '').trim()
    if (nome.length < 3) {
      window.alert('Digite o nome (mínimo 3 letras).')
      return
    }
    setSalvando(item.id)
    try {
      const r = await fetch(`${pb.baseURL.replace(/\/$/, '')}/backend/v1/crm/base/nome`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${pb.authStore.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: item.id, nome, tipo: tipos[item.id] || 'cliente' }),
      })
      if (!r.ok) throw new Error('Não foi possível salvar.')
      await carregar()
    } catch (e) {
      window.alert(getErrorMessage(e))
    } finally {
      setSalvando('')
    }
  }

  const tiposOrdem = useMemo(
    () => ['cliente', 'indefinido', 'sem_nome', 'fornecedor', 'sistema'],
    [],
  )

  if (!isAdmin) {
    return (
      <div className="space-y-5">
        <PageTitle title="Base de clientes" subtitle="Acesso restrito ao administrador" />
        <Empty>Somente um administrador vê o painel da base.</Empty>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageTitle
        title="Base de clientes"
        subtitle="Quem está no cadastro, como está classificado e o que falta para virar venda"
      />

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando a base…</p>
      ) : erro ? (
        <Empty>{erro}</Empty>
      ) : !data ? null : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Contatos na base"
              value={String(data.base.total)}
              hint={`${data.base.com_telefone} com telefone · ${data.base.sem_telefone} sem`}
            />
            <KpiCard
              label="Clientes identificados"
              value={String(data.base.por_tipo.cliente || 0)}
              hint={`${data.base.por_tipo.fornecedor || 0} fornecedores fora das campanhas`}
              tone="good"
            />
            <KpiCard
              label="Compraram (ERP)"
              value={String(data.vendas.compradores)}
              hint={`${data.vendas.pedidos} pedidos · ticket ${brl(data.vendas.ticket_medio)}`}
            />
            <KpiCard
              label="Sem nome para recuperar"
              value={String(data.recuperaveis_validos)}
              hint="Falaram no WhatsApp sem informar nome"
              tone={data.recuperaveis_validos > 0 ? 'warn' : undefined}
            />
          </div>

          {/* Como a base está classificada */}
          <div className="rounded-xl border bg-white p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Como a base está classificada
            </h2>
            <div className="mt-4 space-y-2">
              {tiposOrdem.map((t) => {
                const n = data.base.por_tipo[t] || 0
                const pct = data.base.total > 0 ? Math.round((n / data.base.total) * 100) : 0
                return (
                  <div key={t}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2">
                        <Pill
                          label={labelOf(CONTACT_TIPO, t)}
                          className={chipOf(CONTACT_TIPO, t)}
                        />
                      </span>
                      <span className="text-muted-foreground">
                        {n} · {pct}%
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-slate-800"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Fornecedor e balcão ficam fora da régua de recompra e de qualquer campanha de venda.
            </p>
          </div>

          {/* RFM */}
          <div className="rounded-xl border bg-white p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Segmentação por comportamento de compra
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Calculada só sobre quem tem pedido registrado no ERP — o resto aparece como “sem
              compra” porque a base é de 2019 e o ERP tem 8 meses.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {Object.entries(data.rfm)
                .sort((a, b) => b[1] - a[1])
                .map(([k, v]) => (
                  <div
                    key={k}
                    className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"
                  >
                    <Pill label={labelOf(RFM_SEGMENTS, k)} className={chipOf(RFM_SEGMENTS, k)} />
                    <span className="font-semibold">{v}</span>
                  </div>
                ))}
            </div>
          </div>

          {/* Vendas reais */}
          <div className="rounded-xl border bg-white p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Vendas registradas (ERP)
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Receita</p>
                <p className="text-lg font-semibold">{brl(data.vendas.receita)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Pedidos de cliente</p>
                <p className="text-lg font-semibold">{data.vendas.pedidos}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Taxa de recompra</p>
                <p className="text-lg font-semibold">{data.vendas.taxa_recompra}%</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Pedidos de balcão</p>
                <p className="text-lg font-semibold">{data.vendas.pedidos_balcao}</p>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Pedidos de balcão são os lançados como “Consumidor Final” — contam na receita da loja,
              mas não identificam cliente, então não entram no RFM.
            </p>
          </div>

          {/* O que fazer agora */}
          {data.acoes.length > 0 ? (
            <div className="rounded-xl border bg-white">
              <div className="border-b px-4 py-3">
                <h2 className="text-sm font-semibold">O que fazer agora</h2>
                <p className="text-xs text-muted-foreground">
                  Em ordem de impacto — do mais fácil ao que exige mais trabalho
                </p>
              </div>
              {data.acoes.map((a) => (
                <Row key={a.prioridade}>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                    {a.prioridade}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{a.titulo}</p>
                    <p className="text-xs text-muted-foreground">{a.detalhe}</p>
                  </div>
                  <Link to={a.rota} className="text-xs font-medium text-slate-600 hover:underline">
                    Abrir {a.tela}
                  </Link>
                </Row>
              ))}
            </div>
          ) : null}

          {/* Fila de recuperação dos sem nome */}
          {data.fila_recuperacao.length > 0 ? (
            <div className="rounded-xl border bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold">
                    Recuperar contatos sem nome ({data.fila_recuperacao.length})
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Falaram com a loja no WhatsApp e não informaram o nome. Ao descobrir na
                    conversa, grave aqui — o contato sai desta fila e entra na régua de recompra.
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => void carregar()}>
                  <RefreshCw className="h-4 w-4" /> Atualizar
                </Button>
              </div>
              {data.fila_recuperacao.slice(0, 40).map((c) => (
                <Row key={c.id}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{c.name || 'Sem nome'}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.phone || c.phone_digits}
                      {c.comprou ? ' · já tem pedido no ERP' : ''}
                    </p>
                  </div>
                  <Input
                    value={nomes[c.id] || ''}
                    onChange={(e) => setNomes({ ...nomes, [c.id]: e.target.value })}
                    placeholder="Nome descoberto"
                    className="h-9 w-44"
                  />
                  <select
                    value={tipos[c.id] || 'cliente'}
                    onChange={(e) => setTipos({ ...tipos, [c.id]: e.target.value })}
                    className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="cliente">Cliente</option>
                    <option value="fornecedor">Fornecedor</option>
                  </select>
                  <Button size="sm" onClick={() => void salvarNome(c)} disabled={salvando === c.id}>
                    {salvando === c.id ? (
                      '…'
                    ) : (
                      <>
                        <Check className="h-4 w-4" /> Salvar
                      </>
                    )}
                  </Button>
                </Row>
              ))}
              {data.fila_recuperacao.length > 40 ? (
                <div className="border-t px-4 py-3 text-xs text-muted-foreground">
                  Mostrando os 40 primeiros de {data.fila_recuperacao.length}. Use a tela Contatos
                  para buscar os demais.
                </div>
              ) : null}
            </div>
          ) : (
            <div className="rounded-xl border bg-white p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-emerald-700">
                <UserPlus className="h-4 w-4" /> Nenhum contato sem nome na fila.
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
