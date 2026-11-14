import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarCheck,
  RefreshCw,
  ShoppingBag,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { PageTitle, Pill } from '@/components/ui-kit'
import { Button } from '@/components/ui/button'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Painel = {
  gerado_em: string
  mes_referencia: string
  faturamento: {
    mes_atual: number
    mes_anterior: number
    mesmo_mes_ano_anterior: number
    variacao_mes_pct: number | null
    variacao_ano_pct: number | null
    total_periodo: number
  }
  pedidos: { mes_atual: number; mes_anterior: number; total: number; cancelados: number }
  ticket_medio: number
  ticket_por_criterio?: {
    mes_atual: { rotulo: string; valor: number; soma: number; pedidos: number }
    historico_sem_cancelado: { rotulo: string; valor: number; soma: number; pedidos: number }
    historico_todos: { rotulo: string; valor: number; soma: number; pedidos: number }
  }
  margem: { pct: number | null; custo_conhecido: number; observacao: string }
  pipeline: { por_etapa: Record<string, { qtd: number; valor: number }>; valor_aberto: number }
  crm: {
    contatos_total: number
    contatos_com_telefone: number
    com_compra: number
    sem_compra: number
    rfm: Record<string, number>
  }
  quebras: {
    por_status: Record<string, number>
    por_vendedor: Record<string, { pedidos: number; valor: number }>
    por_segmento: Record<string, number>
    por_mes: Record<string, number>
    por_loja: Record<string, number>
    por_categoria: Record<string, { itens: number; valor: number }>
  }
  alertas: { tipo: string; nivel: string; texto: string }[]
}

function brl(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

const SEG_LABEL: Record<string, string> = {
  campeao: 'Campeão',
  fiel: 'Fiel',
  potencial: 'Potencial',
  em_risco: 'Em risco',
  hibernando: 'Hibernando',
  perdido: 'Perdido',
  novo: 'Novo (1 compra)',
  sem_compra: 'Nunca comprou',
  nao_calculado: 'Sem cálculo',
}
const SEG_COR: Record<string, string> = {
  campeao: 'bg-emerald-100 text-emerald-800',
  fiel: 'bg-emerald-50 text-emerald-700',
  potencial: 'bg-sky-100 text-sky-800',
  em_risco: 'bg-amber-100 text-amber-800',
  hibernando: 'bg-orange-100 text-orange-800',
  perdido: 'bg-rose-100 text-rose-800',
  novo: 'bg-slate-100 text-slate-700',
  sem_compra: 'bg-slate-100 text-slate-500',
}

function Kpi({
  label,
  valor,
  detalhe,
  variacao,
  tom,
}: {
  label: string
  valor: string
  detalhe?: string
  variacao?: number | null
  tom?: 'bom' | 'ruim'
}) {
  return (
    <div className="rounded-xl border bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-1 flex items-baseline gap-2">
        <p
          className={`text-2xl font-semibold ${
            tom === 'bom' ? 'text-emerald-600' : tom === 'ruim' ? 'text-rose-600' : 'text-slate-900'
          }`}
        >
          {valor}
        </p>
        {variacao !== undefined && variacao !== null ? (
          <span
            className={`flex items-center gap-0.5 text-xs font-medium ${
              variacao >= 0 ? 'text-emerald-600' : 'text-rose-600'
            }`}
          >
            {variacao >= 0 ? (
              <ArrowUpRight className="h-3 w-3" />
            ) : (
              <ArrowDownRight className="h-3 w-3" />
            )}
            {Math.abs(variacao)}%
          </span>
        ) : null}
      </div>
      {detalhe ? <p className="mt-1 text-xs text-muted-foreground">{detalhe}</p> : null}
    </div>
  )
}

export default function Painel() {
  const { user } = useAuth()
  const [d, setD] = useState<Painel | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const r = (await pb.send('/backend/v1/crm/painel', { method: 'GET' })) as Painel
      setD(r)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    carregar()
  }, [])

  const meses = d ? Object.keys(d.quebras.por_mes).sort().slice(-6) : []
  const maxMes = d ? Math.max(1, ...meses.map((m) => d.quebras.por_mes[m] || 0)) : 1
  const vendedores = d
    ? Object.entries(d.quebras.por_vendedor).sort((a, b) => b[1].valor - a[1].valor)
    : []
  const maxVend = vendedores.length ? Math.max(...vendedores.map((v) => v[1].valor)) : 1
  const segmentos = d ? Object.entries(d.crm.rfm).sort((a, b) => b[1] - a[1]) : []

  return (
    <div className="space-y-6">
      <PageTitle
        title={`Olá, ${(user?.name || 'equipe').split(' ')[0]}`}
        subtitle={
          d
            ? `Dados reais do CRM · referência ${d.mes_referencia} · atualizado ${new Date(
                d.gerado_em,
              ).toLocaleString('pt-BR')}`
            : 'Carregando os números da loja'
        }
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}
      {carregando && !d ? (
        <div className="rounded-xl border bg-white p-6 text-sm text-muted-foreground">
          Calculando a partir dos pedidos reais…
        </div>
      ) : null}

      {d ? (
        <>
          {/* KPIs principais */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label={`Faturamento ${d.mes_referencia}`}
              valor={brl(d.faturamento.mes_atual)}
              detalhe={`Mês anterior ${brl(d.faturamento.mes_anterior)}`}
              variacao={d.faturamento.variacao_mes_pct}
            />
            <Kpi
              label="Ticket médio do mês"
              valor={brl(d.ticket_medio)}
              detalhe={
                d.ticket_por_criterio
                  ? `Histórico sem cancelado: ${brl(d.ticket_por_criterio.historico_sem_cancelado.valor)}`
                  : `${d.pedidos.total} pedidos no histórico`
              }
            />
            <Kpi
              label="Pedidos no mês"
              valor={String(d.pedidos.mes_atual)}
              detalhe={`${d.pedidos.cancelados} cancelados no total`}
            />
            <Kpi
              label="Margem estimada"
              valor={d.margem.pct !== null ? `${d.margem.pct}%` : '—'}
              detalhe={
                d.margem.pct !== null
                  ? `${d.margem.custo_conhecido} itens com custo`
                  : 'Falta importar itens dos pedidos'
              }
              tom={d.margem.pct !== null && d.margem.pct >= 30 ? 'bom' : undefined}
            />
          </div>

          {/* alertas */}
          {d.alertas.length ? (
            <div className="rounded-xl border bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                <AlertTriangle className="h-4 w-4" />
                O que precisa de atenção
              </h2>
              <div className="mt-3 space-y-2">
                {d.alertas.map((a, i) => (
                  <div
                    key={i}
                    className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${
                      a.nivel === 'critico'
                        ? 'bg-rose-50 text-rose-800'
                        : a.nivel === 'atencao'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span className="mt-0.5">
                      {a.nivel === 'critico' ? '🔴' : a.nivel === 'atencao' ? '🟡' : 'ℹ️'}
                    </span>
                    <span>{a.texto}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* faturamento por mês */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border bg-white p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  <TrendingUp className="h-4 w-4" />
                  Faturamento por mês
                </h2>
                <span className="text-xs text-muted-foreground">
                  total {brl(d.faturamento.total_periodo)}
                </span>
              </div>
              <div className="mt-4 space-y-2">
                {meses.map((m) => {
                  const v = d.quebras.por_mes[m] || 0
                  return (
                    <div key={m} className="flex items-center gap-3 text-xs">
                      <span className="w-16 shrink-0 text-muted-foreground">
                        {m.slice(5)}/{m.slice(2, 4)}
                      </span>
                      <div className="h-4 flex-1 overflow-hidden rounded bg-slate-100">
                        <div
                          className="h-full rounded bg-slate-800"
                          style={{ width: `${Math.max(2, (v / maxMes) * 100)}%` }}
                        />
                      </div>
                      <span className="w-24 shrink-0 text-right font-medium">{brl(v)}</span>
                    </div>
                  )
                })}
                {!meses.length ? (
                  <p className="text-sm text-muted-foreground">Sem pedidos datados.</p>
                ) : null}
              </div>
            </div>

            {/* CRM / RFM */}
            <div className="rounded-xl border bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                <Users className="h-4 w-4" />
                Base de clientes
              </h2>
              <p className="mt-2 text-2xl font-semibold">{d.crm.contatos_total}</p>
              <p className="text-xs text-muted-foreground">
                {d.crm.contatos_com_telefone} com telefone · {d.crm.com_compra} já compraram
              </p>
              <div className="mt-3 space-y-1.5">
                {segmentos.map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between text-xs">
                    <Pill label={SEG_LABEL[k] || k} className={SEG_COR[k] || 'bg-slate-100'} />
                    <span className="font-medium">{v}</span>
                  </div>
                ))}
              </div>
              <Link
                to="/agenda"
                className="mt-3 flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white"
              >
                <CalendarCheck className="h-3 w-3" />
                Abrir agenda do dia
              </Link>
            </div>
          </div>

          {/* vendedores + status */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border bg-white p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Por vendedor
              </h2>
              <div className="mt-3 space-y-2">
                {vendedores.map(([nome, dados]) => (
                  <div key={nome}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">
                        {nome === 'sem_vendedor' ? 'Sem vendedor' : nome}
                      </span>
                      <span className="text-muted-foreground">
                        {dados.pedidos} pedidos · {brl(dados.valor)}
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-sky-600"
                        style={{ width: `${Math.max(2, (dados.valor / maxVend) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
                {!vendedores.length ? (
                  <p className="text-sm text-muted-foreground">Sem dados de vendedor.</p>
                ) : null}
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                <ShoppingBag className="h-4 w-4" />
                Situação dos pedidos
              </h2>
              <div className="mt-3 space-y-1.5 text-sm">
                {Object.entries(d.quebras.por_status)
                  .sort((a, b) => b[1] - a[1])
                  .map(([st, qtd]) => (
                    <div key={st} className="flex items-center justify-between">
                      <span className="capitalize text-slate-600">{st}</span>
                      <span className="font-medium">{qtd}</span>
                    </div>
                  ))}
              </div>
              <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                Segmento:{' '}
                {Object.entries(d.quebras.por_segmento)
                  .map(([k, v]) => `${k} ${v}`)
                  .join(' · ') || '—'}
              </div>
            </div>
          </div>

          {/* categoria */}
          {Object.keys(d.quebras.por_categoria).length ? (
            <div className="rounded-xl border bg-white p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Por categoria
              </h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(d.quebras.por_categoria)
                  .sort((a, b) => b[1].valor - a[1].valor)
                  .map(([cat, dados]) => (
                    <div key={cat} className="rounded-lg bg-slate-50 px-3 py-2">
                      <p className="text-xs capitalize text-muted-foreground">{cat}</p>
                      <p className="font-semibold">{brl(dados.valor)}</p>
                      <p className="text-xs text-muted-foreground">{dados.itens} itens</p>
                    </div>
                  ))}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-medium">Margem e categoria ainda não aparecem</p>
              <p className="mt-1 text-amber-800">
                Falta importar os itens dos 336 pedidos do Tiny. São 336 leituras (~11 min). Depois
                disso esta seção se enche sozinha.
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={carregar} disabled={carregando}>
              {carregando ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Target className="h-4 w-4" />
              )}
              Recalcular
            </Button>
            <Link
              to="/pedidos"
              className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium hover:bg-slate-50"
            >
              Ver pedidos
            </Link>
            <Link
              to="/agenda"
              className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium hover:bg-slate-50"
            >
              Agenda do dia
            </Link>
          </div>
        </>
      ) : null}
    </div>
  )
}
