// MEU PAINEL (vendedor) — o lugar do vendedor trabalhar.
//
// DECISÃO DO DONO (15/11/2026): o vendedor NÃO usa o app do cliente. O app da
// AllPremmy é para CLIENTE e REVENDEDOR (venda). O vendedor trabalha no CRM:
// aqui ele fala com o cliente e vê o que precisa sobre a própria comissão e o
// total vendido.
//
// Por que uma tela e não o app: quem atende precisa de teclado, tela grande e
// histórico do cliente — e isso é o CRM. O app do cliente é a vitrine.
//
// O que esta tela NÃO faz: criar pedido. A venda continua sendo registrada em
// Pedidos. Esta tela mostra o número que o vendedor usa para decidir "falta
// quanto para bater a meta hoje".
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck, MessageCircle, RefreshCw, TrendingUp, Trophy } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Empty, KpiCard, PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Tarefa = {
  id: string
  tipo: string
  titulo: string
  quando: string
  atrasada: boolean
  deal: string
  contact: string
}

type Painel = {
  vendedor: { id: string; nome: string; admin: boolean; comissao_pct: number }
  periodo: string
  meta: {
    valor: number
    origem: string
    vendido: number
    percentual: number
    falta: number
    dias_restantes: number
    por_dia_necessario: number
    status: 'sem_meta' | 'batida' | 'no_caminho' | 'atencao'
  }
  hoje: {
    vendido: number
    pedidos: number
    tarefas: Tarefa[]
    tarefas_total: number
    atrasadas: number
  }
  mes: {
    pedidos: number
    pecas: number
    ticket_medio: number
    funil_aberto: number
    funil_valor: number
  }
  comissao: {
    percentual: number
    devida: number
    paga: number
    saldo: number
    configurada: boolean
  }
}

type Ranking = {
  periodo: string
  minha_posicao: number
  total_vendedores: number
  ranking: {
    posicao: number
    nome: string
    eu: boolean
    total: number | null
    percentual: number
  }[]
  admin: boolean
}

function brl(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function hora(iso: string) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  } catch (_) {
    return ''
  }
}

export default function MeuPainel() {
  const { isAdmin } = useAuth()
  const [p, setP] = useState<Painel | null>(null)
  const [r, setR] = useState<Ranking | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const [painel, ranking] = await Promise.all([
        pb.send('/backend/v1/app/vendedor/painel', { method: 'GET' }) as Promise<Painel>,
        pb
          .send('/backend/v1/app/vendedor/ranking', { method: 'GET' })
          .catch(() => null) as Promise<Ranking | null>,
      ])
      setP(painel)
      setR(ranking)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (carregando) return <p className="text-sm text-muted-foreground">Carregando seu painel…</p>

  if (erro) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {erro}
      </div>
    )
  }

  if (!p) return <Empty>Não foi possível carregar o painel.</Empty>

  const m = p.meta
  const corBarra =
    m.status === 'batida'
      ? 'bg-emerald-500'
      : m.status === 'no_caminho'
        ? 'bg-sky-500'
        : m.status === 'atencao'
          ? 'bg-amber-500'
          : 'bg-slate-300'

  const periodoLabel = new Date(p.periodo + '-02T12:00:00').toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  })

  return (
    <div className="max-w-5xl space-y-5">
      <PageTitle
        title={`Meu painel · ${p.vendedor.nome || 'Vendedor'}`}
        subtitle={`${periodoLabel}${p.vendedor.admin ? ' · visão do time inteiro' : ' · seus números'}`}
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {/* meta do mês: o número que decide o dia */}
      <div className="rounded-xl border bg-white p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Meta do mês
            </p>
            {m.valor > 0 ? (
              <p className="mt-1 text-2xl font-semibold tracking-tight">
                {brl(m.vendido)}{' '}
                <span className="text-base font-normal text-muted-foreground">
                  de {brl(m.valor)}
                </span>
              </p>
            ) : (
              <p className="mt-1 text-lg font-medium text-amber-700">Meta não definida</p>
            )}
          </div>
          {m.valor > 0 ? (
            <div className="text-right">
              <p className="text-2xl font-semibold">{m.percentual}%</p>
              {m.falta > 0 ? (
                <p className="text-xs text-muted-foreground">
                  faltam {brl(m.falta)} · {m.dias_restantes} dia(s)
                </p>
              ) : (
                <p className="text-xs font-medium text-emerald-600">Meta batida ✓</p>
              )}
            </div>
          ) : null}
        </div>

        {m.valor > 0 ? (
          <>
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full ${corBarra}`}
                style={{ width: `${Math.min(100, m.percentual)}%` }}
              />
            </div>
            {m.por_dia_necessario > 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Para bater a meta, faltam{' '}
                <strong className="text-slate-700">{brl(m.por_dia_necessario)}</strong> por dia nos
                próximos {m.dias_restantes} dia(s).
              </p>
            ) : null}
          </>
        ) : (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            Sem meta cadastrada, não há como medir o esforço do mês. O administrador define em{' '}
            <Link to="/metas" className="font-medium text-slate-900 underline">
              Metas
            </Link>
            .
          </p>
        )}
      </div>

      {/* números do mês */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Vendido no mês"
          value={brl(m.valor > 0 ? m.vendido : p.mes.pedidos ? m.vendido : 0)}
          hint={`${p.mes.pedidos} pedido(s)`}
          tone="good"
        />
        <KpiCard
          label="Hoje"
          value={brl(p.hoje.vendido)}
          hint={`${p.hoje.pedidos} pedido(s) hoje`}
        />
        <KpiCard
          label="Ticket médio"
          value={brl(p.mes.ticket_medio)}
          hint={`${p.mes.pecas} peça(s)`}
        />
        <KpiCard
          label="Funil aberto"
          value={brl(p.mes.funil_valor)}
          hint={`${p.mes.funil_aberto} oportunidade(s) em andamento`}
        />
      </div>

      {/* comissão — o motivo pelo qual o vendedor abre a tela */}
      <div className="rounded-xl border bg-white p-4">
        <p className="text-sm font-semibold">Comissão</p>
        {p.comissao.configurada ? (
          <>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">
                  Devida ({p.comissao.percentual}%)
                </p>
                <p className="text-lg font-semibold">{brl(p.comissao.devida)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Já recebida</p>
                <p className="text-lg font-semibold">{brl(p.comissao.paga)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">A receber</p>
                <p
                  className={`text-lg font-semibold ${
                    p.comissao.saldo > 0 ? 'text-emerald-600' : 'text-slate-500'
                  }`}
                >
                  {brl(p.comissao.saldo)}
                </p>
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
              Calculada sobre tudo o que foi vendido no mês e não foi cancelado. Quando o
              administrador registra o pagamento, o saldo diminui.
            </p>
          </>
        ) : (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            Seu percentual de comissão ainda não foi definido. Fale com o administrador.
          </p>
        )}
      </div>

      {/* agenda do dia */}
      <div className="rounded-xl border bg-white">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <CalendarCheck className="h-4 w-4" />
            Para hoje
            {p.hoje.atrasadas > 0 ? (
              <Pill
                label={`${p.hoje.atrasadas} atrasada(s)`}
                className="bg-rose-100 text-rose-700"
              />
            ) : null}
          </p>
          <Link to="/agenda" className="text-xs font-medium text-slate-600 underline">
            Ver agenda completa
          </Link>
        </div>
        {p.hoje.tarefas.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            Nada agendado para hoje. Abra a agenda do dia para ver quem vale uma abordagem.
          </p>
        ) : (
          <div>
            {p.hoje.tarefas.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-sm last:border-0"
              >
                <span className="w-12 shrink-0 text-xs font-medium text-muted-foreground">
                  {hora(t.quando)}
                </span>
                <span className="min-w-0 flex-1 truncate">{t.titulo || t.tipo}</span>
                {t.atrasada ? (
                  <Pill label="atrasada" className="bg-rose-100 text-rose-700" />
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ranking */}
      {r && r.ranking.length > 0 ? (
        <div className="rounded-xl border bg-white p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Trophy className="h-4 w-4" />
            Ranking do mês
            {r.minha_posicao > 0 ? (
              <span className="text-xs font-normal text-muted-foreground">
                você está em {r.minha_posicao}º de {r.total_vendedores}
              </span>
            ) : null}
          </p>
          <div className="mt-3 space-y-1">
            {r.ranking.map((x) => (
              <div
                key={x.posicao + x.nome}
                className={`flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm ${
                  x.eu ? 'bg-slate-900 text-white' : ''
                }`}
              >
                <span className="w-6 shrink-0 text-xs font-semibold opacity-70">{x.posicao}º</span>
                <span className="min-w-0 flex-1 truncate">{x.nome}</span>
                <span className="text-xs opacity-70">{x.percentual}% da meta</span>
                {x.total !== null ? (
                  <span className="w-24 text-right text-xs font-semibold">{brl(x.total)}</span>
                ) : (
                  <span className="w-24 text-right text-xs opacity-50">—</span>
                )}
              </div>
            ))}
          </div>
          {!r.admin ? (
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
              Cada vendedor vê o próprio faturamento; o dos colegas só o administrador vê.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* atalhos */}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={carregar}>
          <RefreshCw className="h-3.5 w-3.5" /> Atualizar
        </Button>
        <Link to="/agenda">
          <Button variant="outline" size="sm">
            <MessageCircle className="h-3.5 w-3.5" /> Agenda do dia
          </Button>
        </Link>
        <Link to="/funil">
          <Button variant="outline" size="sm">
            <TrendingUp className="h-3.5 w-3.5" /> Meu funil
          </Button>
        </Link>
      </div>
    </div>
  )
}
