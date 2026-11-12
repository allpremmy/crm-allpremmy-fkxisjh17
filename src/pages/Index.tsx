import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth } from '@/lib/auth'
import {
  OPEN_STAGES,
  ORDER_STATUS,
  STAGES,
  AFTER_STATUS,
  ACTIVITY_KIND,
  brl,
  chipOf,
  fmtDate,
  isOverdue,
  isThisMonth,
  isToday,
  labelOf,
  monthInput,
  type Activity,
  type AfterSale,
  type Contact,
  type Deal,
  type Goal,
  type Order,
} from '@/lib/crm'
import { Empty, KpiCard, PageTitle, Pill, Row } from '@/components/ui-kit'
import { cn } from '@/lib/utils'

export default function Painel() {
  const { user } = useAuth()
  const { items: deals, loading } = useList<Deal>('deals', { sort: '-created', expand: 'contact' })
  const { items: contacts } = useList<Contact>('contacts', { sort: '-created' })
  const { items: orders } = useList<Order>('orders', { sort: '-created', expand: 'contact' })
  const { items: activities, reload: reloadActivities } = useList<Activity>('activities', {
    sort: 'due',
    expand: 'contact,deal',
  })
  const { items: afterSales } = useList<AfterSale>('after_sales', {
    sort: '-created',
    expand: 'contact',
  })
  const { items: goals } = useList<Goal>('goals', { sort: '-period' })

  const openDeals = deals.filter((d) => OPEN_STAGES.includes(d.stage || 'novo'))
  const pipeline = openDeals.reduce((s, d) => s + (d.value || 0), 0)
  const wonThisMonth = deals.filter((d) => d.stage === 'ganho' && isThisMonth(d.updated))
  const wonValue = wonThisMonth.reduce((s, d) => s + (d.value || 0), 0)
  const closed = deals.filter((d) => d.stage === 'ganho' || d.stage === 'perdido')
  const conversion =
    closed.length > 0
      ? Math.round((deals.filter((d) => d.stage === 'ganho').length / closed.length) * 100)
      : 0
  const revenueMonth = orders
    .filter((o) => o.status !== 'cancelado' && o.status !== 'rascunho')
    .filter((o) => isThisMonth(o.placed_at || o.created))
    .reduce((s, o) => s + Math.max(0, (o.total || 0) - (o.discount || 0)), 0)
  const openAfterSales = afterSales.filter(
    (a) => a.status === 'aberto' || a.status === 'em_analise',
  )
  const pending = activities.filter((a) => !a.done)
  const today = pending.filter((a) => isToday(a.due))
  const overdue = pending.filter((a) => isOverdue(a.due))

  const currentGoal = goals.find((g) => g.period === monthInput())
  const goalPct =
    currentGoal && currentGoal.target_amount
      ? Math.min(100, Math.round((revenueMonth / currentGoal.target_amount) * 100))
      : 0

  const funnel = useMemo(
    () =>
      STAGES.filter((s) => OPEN_STAGES.includes(s.value)).map((s) => ({
        ...s,
        count: deals.filter((d) => (d.stage || 'novo') === s.value).length,
        value: deals
          .filter((d) => (d.stage || 'novo') === s.value)
          .reduce((sum, d) => sum + (d.value || 0), 0),
      })),
    [deals],
  )
  const maxFunnel = Math.max(1, ...funnel.map((f) => f.count))

  async function completeActivity(a: Activity) {
    try {
      await pb.collection('activities').update(a.id, { done: true })
      await reloadActivities()
    } catch {
      /* ignora */
    }
  }

  return (
    <div className="space-y-6">
      <PageTitle
        title={`Olá, ${(user?.name || 'equipe').split(' ')[0]}`}
        subtitle="Visão do funil, faturamento do mês e o que precisa de atenção hoje"
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Faturamento no mês"
          value={brl(revenueMonth)}
          hint={
            currentGoal
              ? `Meta ${brl(currentGoal.target_amount)} · ${goalPct}%`
              : 'Sem meta definida'
          }
          tone={currentGoal && goalPct >= 100 ? 'good' : undefined}
        />
        <KpiCard
          label="Em negociação"
          value={brl(pipeline)}
          hint={`${openDeals.length} oportunidades abertas`}
        />
        <KpiCard
          label="Ganhos no mês"
          value={brl(wonValue)}
          hint={`${wonThisMonth.length} vendas fechadas`}
          tone="good"
        />
        <KpiCard
          label="Conversão"
          value={`${conversion}%`}
          hint={`${closed.length} oportunidades encerradas`}
          tone={conversion >= 50 ? 'good' : undefined}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border bg-white p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Funil por etapa
            </h2>
            <Link to="/funil" className="text-xs font-medium text-slate-600 hover:underline">
              Abrir funil
            </Link>
          </div>
          <div className="mt-4 space-y-3">
            {loading ? (
              <p className="text-sm text-muted-foreground">Carregando…</p>
            ) : (
              funnel.map((f) => (
                <div key={f.value}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{f.label}</span>
                    <span className="text-muted-foreground">
                      {f.count} · {brl(f.value)}
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-slate-900"
                      style={{ width: `${Math.round((f.count / maxFunnel) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Precisa de atenção
          </h2>
          <div className="mt-4 space-y-3 text-sm">
            <Link
              to="/funil"
              className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2"
            >
              <span>Tarefas para hoje</span>
              <span className="font-semibold">{today.length}</span>
            </Link>
            <Link
              to="/funil"
              className="flex items-center justify-between rounded-lg bg-rose-50 px-3 py-2"
            >
              <span>Tarefas atrasadas</span>
              <span className="font-semibold">{overdue.length}</span>
            </Link>
            <Link
              to="/pos-venda"
              className="flex items-center justify-between rounded-lg bg-sky-50 px-3 py-2"
            >
              <span>Trocas em aberto</span>
              <span className="font-semibold">{openAfterSales.length}</span>
            </Link>
            <Link
              to="/contatos"
              className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2"
            >
              <span>Contatos na base</span>
              <span className="font-semibold">{contacts.length}</span>
            </Link>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-white">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Próximas tarefas</h2>
            <Link to="/funil" className="text-xs text-slate-600 hover:underline">
              Ver funil
            </Link>
          </div>
          {pending.length === 0 ? (
            <div className="p-4">
              <Empty>Nenhuma tarefa pendente. Tudo em dia.</Empty>
            </div>
          ) : (
            pending.slice(0, 6).map((a) => (
              <Row key={a.id}>
                <input
                  type="checkbox"
                  checked={!!a.done}
                  onChange={() => completeActivity(a)}
                  className="h-4 w-4"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{a.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {labelOf(ACTIVITY_KIND, a.kind)}
                    {a.expand?.contact?.name ? ` · ${a.expand.contact.name}` : ''}
                  </p>
                </div>
                <span
                  className={cn(
                    'text-xs',
                    isOverdue(a.due) ? 'font-medium text-rose-600' : 'text-muted-foreground',
                  )}
                >
                  {fmtDate(a.due)}
                </span>
              </Row>
            ))
          )}
        </div>

        <div className="rounded-xl border bg-white">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Pedidos recentes</h2>
            <Link to="/pedidos" className="text-xs text-slate-600 hover:underline">
              Ver todos
            </Link>
          </div>
          {orders.length === 0 ? (
            <div className="p-4">
              <Empty>Nenhum pedido registrado ainda.</Empty>
            </div>
          ) : (
            orders.slice(0, 6).map((o) => (
              <Row key={o.id}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{o.code || 'Pedido'}</p>
                    <Pill
                      label={labelOf(ORDER_STATUS, o.status)}
                      className={chipOf(ORDER_STATUS, o.status)}
                    />
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {o.expand?.contact?.name || 'Cliente'} · {fmtDate(o.placed_at)}
                  </p>
                </div>
                <span className="font-semibold">{brl((o.total || 0) - (o.discount || 0))}</span>
              </Row>
            ))
          )}
        </div>
      </div>

      {openAfterSales.length > 0 ? (
        <div className="rounded-xl border bg-white">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Pós-venda em aberto</h2>
            <Link to="/pos-venda" className="text-xs text-slate-600 hover:underline">
              Ver pós-venda
            </Link>
          </div>
          {openAfterSales.slice(0, 4).map((a) => (
            <Row key={a.id}>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{a.reason || 'Registro de pós-venda'}</p>
                <p className="text-xs text-muted-foreground">
                  {a.expand?.contact?.name || 'Cliente'} · aberto em {fmtDate(a.opened_at)}
                </p>
              </div>
              <Pill
                label={labelOf(AFTER_STATUS, a.status)}
                className={chipOf(AFTER_STATUS, a.status)}
              />
            </Row>
          ))}
        </div>
      ) : null}
    </div>
  )
}
