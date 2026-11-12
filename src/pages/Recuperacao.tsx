import { useMemo, useState } from 'react'
import { MessageCircle, Search } from 'lucide-react'
import { useList } from '@/lib/useList'
import {
  SEGMENTS,
  brl,
  fmtDate,
  labelOf,
  whatsappLink,
  type Contact,
  type Order,
  type OrderItem,
  type Product,
} from '@/lib/crm'
import { Input } from '@/components/ui/input'
import { Empty, PageTitle, Pill, Row } from '@/components/ui-kit'
import { cn } from '@/lib/utils'

type Bucket = 'recompra' | '60' | '90' | '180'

const BUCKETS: { key: Bucket; label: string; hint: string }[] = [
  { key: 'recompra', label: 'Recompra vencida', hint: 'Perfumaria no prazo médio de consumo' },
  { key: '60', label: '60–89 dias', hint: 'Novidade de coleção' },
  { key: '90', label: '90–179 dias', hint: 'Reposição / oferta de retorno' },
  { key: '180', label: '180+ dias', hint: 'Reativação com condição' },
]

function daysSince(value?: string | null): number | null {
  if (!value) return null
  const d = new Date(value.replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return null
  return Math.floor((Date.now() - d.getTime()) / 864e5)
}

export default function Recuperacao() {
  const { items: contacts, loading } = useList<Contact>('contacts', { sort: 'name' })
  const { items: orders } = useList<Order>('orders', { sort: '-placed_at' })
  const { items: items_ } = useList<OrderItem>('order_items', { sort: '-created' })
  const { items: products } = useList<Product>('products', { sort: 'name' })
  const [bucket, setBucket] = useState<Bucket>('recompra')
  const [q, setQ] = useState('')

  const data = useMemo(() => {
    const byContact = new Map<string, { last: string | null; total: number; perfumaria: boolean }>()
    for (const o of orders) {
      if (o.status === 'cancelado' || o.status === 'rascunho') continue
      const ref = o.placed_at || o.created
      const cur = byContact.get(o.contact) ?? { last: null, total: 0, perfumaria: false }
      if (!cur.last || (ref && ref > cur.last)) cur.last = ref
      cur.total += Math.max(0, (o.total || 0) - (o.discount || 0))
      byContact.set(o.contact, cur)
    }

    // marca quem comprou perfumaria (item ligado a produto do segmento)
    const perfumeProductIds = new Set(
      products.filter((p) => p.segment === 'perfumaria').map((p) => p.id),
    )
    for (const it of items_) {
      if (!it.product || !perfumeProductIds.has(it.product)) continue
      const order = orders.find((o) => o.id === it.order)
      if (!order) continue
      const cur = byContact.get(order.contact)
      if (cur) cur.perfumaria = true
    }

    const rows = contacts.map((c) => {
      const info = byContact.get(c.id)
      const last = c.last_purchase_at || info?.last || null
      return {
        contact: c,
        last,
        days: daysSince(last),
        total: info?.total ?? 0,
        perfumaria: info?.perfumaria ?? false,
      }
    })

    const recompraDays = 90
    return {
      recompra: rows.filter(
        (r) => r.perfumaria && r.days !== null && r.days >= recompraDays && r.days < 60 + 365,
      ),
      '60': rows.filter((r) => r.days !== null && r.days >= 60 && r.days < 90),
      '90': rows.filter((r) => r.days !== null && r.days >= 90 && r.days < 180),
      '180': rows.filter((r) => r.days !== null && r.days >= 180),
      semHistorico: rows.filter((r) => r.days === null).length,
    }
  }, [contacts, orders, items_, products])

  const current = data[bucket].filter((r) => {
    const term = q.trim().toLowerCase()
    if (!term) return true
    return [r.contact.name, r.contact.phone]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(term))
  })

  return (
    <div className="space-y-5">
      <PageTitle
        title="Recuperação e recompra"
        subtitle="Régua de 60, 90 e 180 dias — mais recompra de perfumaria"
      />

      <div className="flex flex-wrap gap-2">
        {BUCKETS.map((b) => (
          <button
            key={b.key}
            onClick={() => setBucket(b.key)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-xs font-medium',
              bucket === b.key
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'bg-white text-slate-600 hover:bg-slate-50',
            )}
          >
            {b.label}
            <span className="ml-1.5 opacity-70">{data[b.key].length}</span>
          </button>
        ))}
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar cliente…"
          className="pl-9"
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Abordagem desta faixa: {BUCKETS.find((b) => b.key === bucket)?.hint}. Uma pergunta por
        mensagem, no máximo 2 tentativas no mesmo dia, e sempre agendar a próxima tarefa.
      </p>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : current.length === 0 ? (
        <Empty>
          {data.semHistorico > 0 && contacts.length > 0
            ? `Nenhum cliente nesta faixa. ${data.semHistorico} contatos ainda sem compra registrada.`
            : 'Nenhum cliente nesta faixa.'}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          {current.map((r) => {
            const wa = whatsappLink(r.contact.phone)
            return (
              <Row key={r.contact.id}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{r.contact.name}</p>
                    {r.perfumaria ? (
                      <Pill label="Perfumaria" className="bg-violet-50 text-violet-700" />
                    ) : null}
                    {r.contact.segment ? (
                      <span className="text-xs text-muted-foreground">
                        {labelOf(SEGMENTS, r.contact.segment)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Última compra {fmtDate(r.last)} · {r.days ?? '—'} dias · total {brl(r.total)}
                  </p>
                </div>
                {wa ? (
                  <a
                    href={wa}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-md p-2 text-emerald-600 hover:bg-emerald-50"
                    title="Abrir WhatsApp"
                  >
                    <MessageCircle className="h-4 w-4" />
                  </a>
                ) : null}
              </Row>
            )
          })}
        </div>
      )}
    </div>
  )
}
