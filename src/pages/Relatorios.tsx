import { useMemo, useState } from 'react'
import { Download, Filter, X } from 'lucide-react'
import { useList } from '@/lib/useList'
import { useAuth, type AuthUser } from '@/lib/auth'
import {
  CHANNELS,
  OPEN_STAGES,
  ORDER_STATUS,
  SEGMENTS,
  brl,
  chipOf,
  fmtDate,
  labelOf,
  monthInput,
  todayInput,
  type Contact,
  type Deal,
  type Order,
  type OrderItem,
  type Product,
} from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Empty, Field, KpiCard, NativeSelect, PageTitle, Pill, Row } from '@/components/ui-kit'
import { cn } from '@/lib/utils'

type Preset = 'mes' | 'mes_anterior' | '90' | 'ano' | 'tudo' | 'custom'

const PRESETS: { key: Preset; label: string }[] = [
  { key: 'mes', label: 'Este mês' },
  { key: 'mes_anterior', label: 'Mês passado' },
  { key: '90', label: 'Últimos 90 dias' },
  { key: 'ano', label: 'Este ano' },
  { key: 'tudo', label: 'Tudo' },
  { key: 'custom', label: 'Período…' },
]

function iso(d: Date) {
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function rangeOf(preset: Preset): { from: string; to: string } {
  const now = new Date()
  if (preset === 'mes') {
    return { from: `${monthInput(now)}-01`, to: iso(now) }
  }
  if (preset === 'mes_anterior') {
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    const last = new Date(now.getFullYear(), now.getMonth(), 0)
    return { from: iso(first), to: iso(last) }
  }
  if (preset === '90') {
    const from = new Date(now.getTime() - 89 * 864e5)
    return { from: iso(from), to: iso(now) }
  }
  if (preset === 'ano') {
    return { from: `${now.getFullYear()}-01-01`, to: iso(now) }
  }
  return { from: '', to: '' }
}

const dayKey = (v?: string | null) => (v ? v.slice(0, 10) : '')

export default function Relatorios() {
  const { isAdmin } = useAuth()
  const { items: orders, loading } = useList<Order>('orders', {
    sort: '-placed_at',
    expand: 'contact',
  })
  const { items: orderItems } = useList<OrderItem>('order_items', { sort: '-created' })
  const { items: products } = useList<Product>('products', { sort: 'name' })
  const { items: deals } = useList<Deal>('deals', { sort: '-created' })
  const { items: contacts } = useList<Contact>('contacts', { sort: 'name' })
  const { items: team } = useList<AuthUser>('users', { sort: 'name', skip: !isAdmin })

  const [preset, setPreset] = useState<Preset>('mes')
  const [from, setFrom] = useState(rangeOf('mes').from)
  const [to, setTo] = useState(rangeOf('mes').to)
  const [seller, setSeller] = useState('')
  const [channel, setChannel] = useState('')
  const [segment, setSegment] = useState('')
  const [productId, setProductId] = useState('')
  const [status, setStatus] = useState('')
  const [showFilters, setShowFilters] = useState(true)

  function applyPreset(p: Preset) {
    setPreset(p)
    const r = rangeOf(p)
    setFrom(r.from)
    setTo(r.to)
  }

  function clearFilters() {
    applyPreset('mes')
    setSeller('')
    setChannel('')
    setSegment('')
    setProductId('')
    setStatus('')
  }

  const productById = useMemo(() => {
    const m: Record<string, Product> = {}
    products.forEach((p) => (m[p.id] = p))
    return m
  }, [products])

  const contactById = useMemo(() => {
    const m: Record<string, Contact> = {}
    contacts.forEach((c) => (m[c.id] = c))
    return m
  }, [contacts])

  // itens por pedido
  const itemsByOrder = useMemo(() => {
    const m: Record<string, OrderItem[]> = {}
    orderItems.forEach((it) => {
      if (!it.order) return
      ;(m[it.order] = m[it.order] || []).push(it)
    })
    return m
  }, [orderItems])

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (o.status === 'cancelado' || o.status === 'rascunho') {
        if (status !== o.status) return false
      }
      if (status && o.status !== status) return false
      const d = dayKey(o.placed_at || o.created)
      if (from && d < from) return false
      if (to && d > to) return false
      if (seller && o.owner !== seller) return false
      if (channel && o.channel !== channel) return false
      const contact = contactById[o.contact]
      if (segment && contact?.segment && contact.segment !== segment) return false
      if (segment && !contact?.segment) return false
      if (productId) {
        const its = itemsByOrder[o.id] || []
        if (!its.some((it) => it.product === productId)) return false
      }
      return true
    })
  }, [orders, from, to, seller, channel, segment, productId, status, contactById, itemsByOrder])

  const netOf = (o: Order) => Math.max(0, (o.total || 0) - (o.discount || 0))

  const metrics = useMemo(() => {
    const revenue = filteredOrders.reduce((s, o) => s + netOf(o), 0)
    const discount = filteredOrders.reduce((s, o) => s + (o.discount || 0), 0)
    const gross = filteredOrders.reduce((s, o) => s + (o.total || 0), 0)
    const count = filteredOrders.length
    const ticket = count ? revenue / count : 0

    // itens vendidos respeitando o filtro de produto
    let units = 0
    let cogs = 0
    const byProduct: Record<string, { name: string; qty: number; revenue: number }> = {}
    filteredOrders.forEach((o) => {
      const its = itemsByOrder[o.id] || []
      its.forEach((it) => {
        if (productId && it.product !== productId) return
        const p = it.product ? productById[it.product] : undefined
        const qty = it.qty || 0
        const value = qty * (it.unit_price || 0)
        units += qty
        if (p?.cost) cogs += qty * p.cost
        const key = it.product || `desc:${it.description || 'Sem nome'}`
        const cur = byProduct[key] || {
          name: p?.name || it.description || 'Sem nome',
          qty: 0,
          revenue: 0,
        }
        cur.qty += qty
        cur.revenue += value
        byProduct[key] = cur
      })
    })

    const bySeller: Record<string, { revenue: number; count: number }> = {}
    filteredOrders.forEach((o) => {
      const k = o.owner || 'sem-dono'
      const cur = bySeller[k] || { revenue: 0, count: 0 }
      cur.revenue += netOf(o)
      cur.count++
      bySeller[k] = cur
    })

    const byChannel: Record<string, { revenue: number; count: number }> = {}
    filteredOrders.forEach((o) => {
      const k = o.channel || 'outro'
      const cur = byChannel[k] || { revenue: 0, count: 0 }
      cur.revenue += netOf(o)
      cur.count++
      byChannel[k] = cur
    })

    const byDay: Record<string, number> = {}
    filteredOrders.forEach((o) => {
      const k = dayKey(o.placed_at || o.created)
      if (!k) return
      byDay[k] = (byDay[k] || 0) + netOf(o)
    })

    const byMonth: Record<string, number> = {}
    filteredOrders.forEach((o) => {
      const k = dayKey(o.placed_at || o.created).slice(0, 7)
      if (!k) return
      byMonth[k] = (byMonth[k] || 0) + netOf(o)
    })

    const newContacts = contacts.filter((c) => {
      const d = dayKey(c.created)
      if (from && d < from) return false
      if (to && d > to) return false
      if (seller && c.owner !== seller) return false
      return true
    }).length

    const wonDeals = deals.filter((d) => {
      if (d.stage !== 'ganho') return false
      const k = dayKey(d.updated)
      if (from && k < from) return false
      if (to && k > to) return false
      if (seller && d.owner !== seller) return false
      return true
    })

    const closedDeals = deals.filter((d) => {
      if (d.stage !== 'ganho' && d.stage !== 'perdido') return false
      const k = dayKey(d.updated)
      if (from && k < from) return false
      if (to && k > to) return false
      if (seller && d.owner !== seller) return false
      return true
    })

    const lostByReason: Record<string, number> = {}
    deals
      .filter((d) => d.stage === 'perdido')
      .forEach((d) => {
        const k = d.loss_reason || 'outro'
        lostByReason[k] = (lostByReason[k] || 0) + 1
      })

    const pipeline = deals
      .filter((d) => {
        if (!OPEN_STAGES.includes(d.stage || 'novo')) return false
        if (seller && d.owner !== seller) return false
        if (segment && d.segment && d.segment !== segment) return false
        return true
      })
      .reduce((s, d) => s + (d.value || 0), 0)

    return {
      revenue,
      discount,
      gross,
      count,
      ticket,
      units,
      cogs,
      margin: revenue - cogs,
      marginPct: revenue > 0 ? Math.round(((revenue - cogs) / revenue) * 100) : 0,
      byProduct: Object.values(byProduct).sort((a, b) => b.revenue - a.revenue),
      bySeller: Object.entries(bySeller).sort((a, b) => b[1].revenue - a[1].revenue),
      byChannel: Object.entries(byChannel).sort((a, b) => b[1].revenue - a[1].revenue),
      byDay: Object.entries(byDay).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
      byMonth: Object.entries(byMonth).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
      newContacts,
      won: wonDeals.length,
      wonValue: wonDeals.reduce((s, d) => s + (d.value || 0), 0),
      conversion: closedDeals.length ? Math.round((wonDeals.length / closedDeals.length) * 100) : 0,
      lostByReason,
      pipeline,
    }
  }, [
    filteredOrders,
    orderItems,
    itemsByOrder,
    productById,
    contacts,
    deals,
    from,
    to,
    seller,
    segment,
    productId,
  ])

  function exportCsv() {
    const rows = [
      ['Pedido', 'Data', 'Cliente', 'Vendedor', 'Canal', 'Status', 'Bruto', 'Desconto', 'Líquido'],
      ...filteredOrders.map((o) => [
        o.code || o.id,
        dayKey(o.placed_at || o.created),
        o.expand?.contact?.name || contactById[o.contact]?.name || '',
        nameOf(o.owner),
        labelOf(CHANNELS, o.channel),
        labelOf(ORDER_STATUS, o.status),
        String(o.total || 0).replace('.', ','),
        String(o.discount || 0).replace('.', ','),
        String(netOf(o)).replace('.', ','),
      ]),
    ]
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';'))
      .join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `relatorio-${from || 'inicio'}-a-${to || 'hoje'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  function nameOf(id?: string) {
    if (!id) return 'Sem vendedor'
    const u = team.find((t) => t.id === id)
    return u?.name || u?.email || 'Equipe'
  }

  const maxProduct = Math.max(1, ...metrics.byProduct.map((p) => p.revenue))
  const maxSeller = Math.max(1, ...metrics.bySeller.map(([, v]) => v.revenue))
  const maxChannel = Math.max(1, ...metrics.byChannel.map(([, v]) => v.revenue))
  const maxDay = Math.max(1, ...metrics.byDay.map(([, v]) => v))
  const maxMonth = Math.max(1, ...metrics.byMonth.map(([, v]) => v))

  const activeFilters =
    (seller ? 1 : 0) +
    (channel ? 1 : 0) +
    (segment ? 1 : 0) +
    (productId ? 1 : 0) +
    (status ? 1 : 0)

  return (
    <div className="space-y-5">
      <PageTitle
        title="Dashboard de resultados"
        subtitle={`${from ? fmtDate(from) : 'início'} até ${to ? fmtDate(to) : 'hoje'} · ${metrics.count} pedidos${
          activeFilters ? ` · ${activeFilters} filtro(s)` : ''
        }`}
      />

      <div className="rounded-xl border bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              onClick={() => (p.key === 'custom' ? setPreset('custom') : applyPreset(p.key))}
              className={cn(
                'rounded-full border px-3 py-1.5 text-xs font-medium',
                preset === p.key
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {p.label}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowFilters((v) => !v)}>
              <Filter className="h-4 w-4" /> Filtros
              {activeFilters ? (
                <span className="ml-1 rounded-full bg-slate-900 px-1.5 text-[10px] text-white">
                  {activeFilters}
                </span>
              ) : null}
            </Button>
            <Button variant="outline" size="sm" onClick={exportCsv} disabled={!metrics.count}>
              <Download className="h-4 w-4" /> CSV
            </Button>
            {activeFilters ? (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <X className="h-4 w-4" /> Limpar
              </Button>
            ) : null}
          </div>
        </div>

        {showFilters ? (
          <div className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Field label="De">
              <Input
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value)
                  setPreset('custom')
                }}
              />
            </Field>
            <Field label="Até">
              <Input
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value)
                  setPreset('custom')
                }}
              />
            </Field>
            <Field label="Vendedor">
              <NativeSelect
                value={seller}
                onChange={setSeller}
                options={(isAdmin ? team : team.slice(0, 0)).map((t) => ({
                  value: t.id,
                  label: t.name || t.email,
                }))}
                placeholder="Todos"
              />
            </Field>
            <Field label="Canal">
              <NativeSelect
                value={channel}
                onChange={setChannel}
                options={CHANNELS}
                placeholder="Todos"
              />
            </Field>
            <Field label="Segmento do cliente">
              <NativeSelect
                value={segment}
                onChange={setSegment}
                options={SEGMENTS}
                placeholder="Todos"
              />
            </Field>
            <Field label="Produto">
              <NativeSelect
                value={productId}
                onChange={setProductId}
                options={products.map((p) => ({ value: p.id, label: p.name }))}
                placeholder="Todos"
              />
            </Field>
            <Field label="Status do pedido">
              <NativeSelect
                value={status}
                onChange={setStatus}
                options={ORDER_STATUS}
                placeholder="Todos"
              />
            </Field>
          </div>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Faturamento líquido"
          value={brl(metrics.revenue)}
          hint={`Bruto ${brl(metrics.gross)} · desconto ${brl(metrics.discount)}`}
          tone="good"
        />
        <KpiCard
          label="Pedidos"
          value={String(metrics.count)}
          hint={`Ticket médio ${brl(metrics.ticket)}`}
        />
        <KpiCard
          label="Peças vendidas"
          value={String(metrics.units)}
          hint={
            metrics.units && metrics.count
              ? `${(metrics.units / metrics.count).toFixed(1)} por pedido`
              : '—'
          }
        />
        <KpiCard
          label="Margem bruta"
          value={`${metrics.marginPct}%`}
          hint={`${brl(metrics.margin)} sobre ${brl(metrics.revenue)}`}
          tone={metrics.marginPct >= 40 ? 'good' : metrics.marginPct > 0 ? 'warn' : undefined}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Em negociação" value={brl(metrics.pipeline)} hint="Oportunidades abertas" />
        <KpiCard
          label="Ganhos no período"
          value={brl(metrics.wonValue)}
          hint={`${metrics.won} negócios fechados`}
        />
        <KpiCard label="Conversão" value={`${metrics.conversion}%`} hint="Ganhos ÷ encerrados" />
        <KpiCard
          label="Novos contatos"
          value={String(metrics.newContacts)}
          hint="Base cadastrada no período"
        />
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : metrics.count === 0 ? (
        <Empty>
          Nenhum pedido no período com esses filtros. Registre pedidos em Pedidos ou amplie o
          período.
        </Empty>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border bg-white p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Faturamento por mês
              </h2>
              <div className="mt-4 space-y-3">
                {metrics.byMonth.slice(-12).map(([k, v]) => (
                  <div key={k}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium capitalize">{labelMonth(k)}</span>
                      <span className="text-muted-foreground">{brl(v)}</span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-slate-900"
                        style={{ width: `${Math.round((v / maxMonth) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Por vendedor
              </h2>
              <div className="mt-4 space-y-3">
                {metrics.bySeller.map(([id, v]) => (
                  <div key={id}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{nameOf(id === 'sem-dono' ? '' : id)}</span>
                      <span className="text-muted-foreground">
                        {v.count} · {brl(v.revenue)}
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${Math.round((v.revenue / maxSeller) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border bg-white p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Por canal
              </h2>
              <div className="mt-4 space-y-3">
                {metrics.byChannel.map(([k, v]) => (
                  <div key={k}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{labelOf(CHANNELS, k)}</span>
                      <span className="text-muted-foreground">
                        {v.count} · {brl(v.revenue)}
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-sky-500"
                        style={{ width: `${Math.round((v.revenue / maxChannel) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-white">
              <div className="border-b px-4 py-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  Produtos que mais venderam
                </h2>
              </div>
              {metrics.byProduct.slice(0, 10).map((p) => (
                <Row key={p.name}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name}</p>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-violet-500"
                        style={{ width: `${Math.round((p.revenue / maxProduct) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <span className="text-xs text-muted-foreground">{p.qty} un.</span>
                  <span className="font-semibold">{brl(p.revenue)}</span>
                </Row>
              ))}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border bg-white p-5 lg:col-span-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Faturamento por dia
              </h2>
              <div className="mt-4 flex h-32 items-end gap-1">
                {metrics.byDay.map(([k, v]) => (
                  <div
                    key={k}
                    title={`${fmtDate(k)} · ${brl(v)}`}
                    className="flex-1 rounded-t bg-slate-900/80 hover:bg-slate-900"
                    style={{ height: `${Math.max(2, Math.round((v / maxDay) * 100))}%` }}
                  />
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {metrics.byDay.length} dias com venda no período
              </p>
            </div>

            <div className="rounded-xl border bg-white p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Motivos de perda
              </h2>
              <div className="mt-4 space-y-2 text-sm">
                {Object.keys(metrics.lostByReason).length === 0 ? (
                  <p className="text-muted-foreground">Nenhuma perda registrada.</p>
                ) : (
                  Object.entries(metrics.lostByReason)
                    .sort((a, b) => b[1] - a[1])
                    .map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between">
                        <span className="capitalize">{k}</span>
                        <span className="font-semibold">{v}</span>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border bg-white">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-sm font-semibold">Pedidos do período</h2>
              <span className="text-xs text-muted-foreground">{metrics.count} registros</span>
            </div>
            {filteredOrders.slice(0, 15).map((o) => (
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
                    {o.expand?.contact?.name || contactById[o.contact]?.name || 'Cliente'} ·{' '}
                    {nameOf(o.owner)} · {labelOf(CHANNELS, o.channel)}
                  </p>
                </div>
                <span className="text-xs text-muted-foreground">
                  {fmtDate(o.placed_at || o.created)}
                </span>
                <span className="font-semibold">{brl(netOf(o))}</span>
              </Row>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function labelMonth(key: string) {
  const [y, m] = key.split('-')
  if (!y || !m) return key
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('pt-BR', {
    month: 'short',
    year: '2-digit',
  })
}
