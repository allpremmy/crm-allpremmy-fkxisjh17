import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth } from '@/lib/auth'
import {
  CHANNELS,
  ORDER_STATUS,
  SIZES,
  brl,
  chipOf,
  fmtDate,
  labelOf,
  todayInput,
  type Contact,
  type Order,
  type OrderItem,
  type Product,
} from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, Field, NativeSelect, PageTitle, Pill, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type ItemDraft = {
  key: string
  product: string
  description: string
  size: string
  color: string
  qty: string
  unit_price: string
}

type FormState = {
  id?: string
  code: string
  contact: string
  status: string
  channel: string
  discount: string
  placed_at: string
  delivery_at: string
  notes: string
  segmento: string
  forma_pagamento_id: string
  parcelas: string
  items: ItemDraft[]
}

const newItem = (): ItemDraft => ({
  key: Math.random().toString(36).slice(2),
  product: '',
  description: '',
  size: '',
  color: '',
  qty: '1',
  unit_price: '',
})

const EMPTY = (): FormState => ({
  code: '',
  contact: '',
  status: 'confirmado',
  channel: '',
  discount: '',
  placed_at: todayInput(),
  delivery_at: '',
  notes: '',
  segmento: 'varejo',
  forma_pagamento_id: '',
  parcelas: '1',
  items: [newItem()],
})

export default function Pedidos() {
  const { user } = useAuth()
  const {
    items: orders,
    loading,
    reload,
  } = useList<Order>('orders', {
    sort: '-created',
    expand: 'contact',
  })
  const { items: contacts } = useList<Contact>('contacts', { sort: 'name' })
  const { items: products } = useList<Product>('products', { sort: 'name' })
  const { items: formas } = useList<any>('payment_methods', { sort: 'nome' })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY())
  const [editingItems, setEditingItems] = useState<OrderItem[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const visible = useMemo(
    () => (statusFilter ? orders.filter((o) => o.status === statusFilter) : orders),
    [orders, statusFilter],
  )

  const totalOf = (o: Order) => Math.max(0, (o.total || 0) - (o.discount || 0))

  async function openNew() {
    setForm(EMPTY())
    setEditingItems([])
    setError('')
    setOpen(true)
  }

  async function openEdit(o: Order) {
    setError('')
    try {
      const list = await pb.collection('order_items').getFullList<OrderItem>({
        filter: `order = "${o.id}"`,
        sort: 'created',
      })
      setEditingItems(list)
      setForm({
        id: o.id,
        code: o.code ?? '',
        contact: o.contact ?? '',
        status: o.status ?? 'confirmado',
        channel: o.channel ?? '',
        discount: o.discount ? String(o.discount) : '',
        placed_at: o.placed_at ? o.placed_at.slice(0, 10) : '',
        delivery_at: o.delivery_at ? o.delivery_at.slice(0, 10) : '',
        notes: o.notes ?? '',
        segmento: (o as any).segmento ?? 'varejo',
        forma_pagamento_id: (o as any).forma_pagamento_id ?? '',
        parcelas: String((o as any).parcelas ?? 1),
        items: [],
      })
      setOpen(true)
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  function patchItem(key: string, patch: Partial<ItemDraft>) {
    setForm((f) => ({
      ...f,
      items: f.items.map((i) => (i.key === key ? { ...i, ...patch } : i)),
    }))
  }

  const draftTotal = form.items.reduce(
    (sum, i) => sum + (Number(i.qty) || 0) * (Number(i.unit_price) || 0),
    0,
  )

  async function save() {
    if (!form.contact) {
      setError('Selecione o cliente do pedido.')
      return
    }
    const valid = form.items.filter((i) => Number(i.qty) > 0)
    if (!form.id && valid.length === 0) {
      setError('Adicione pelo menos um item ao pedido.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const itemsTotal = valid.reduce(
        (sum, i) => sum + (Number(i.qty) || 0) * (Number(i.unit_price) || 0),
        0,
      )
      const existingTotal = form.id
        ? editingItems.reduce((s, i) => s + (i.qty || 0) * (i.unit_price || 0), 0)
        : 0
      const total = form.id ? existingTotal + itemsTotal : itemsTotal

      const payload: Record<string, any> = {
        contact: form.contact,
        code: form.code || null,
        status: form.status,
        channel: form.channel || null,
        discount: form.discount ? Number(form.discount) : 0,
        placed_at: form.placed_at || null,
        delivery_at: form.delivery_at || null,
        notes: form.notes,
        total,
        segmento: form.segmento || 'varejo',
        forma_pagamento_id: form.forma_pagamento_id || null,
        parcelas: Number(form.parcelas) > 0 ? Number(form.parcelas) : 1,
      }

      let orderId = form.id
      if (orderId) await pb.collection('orders').update(orderId, payload)
      else {
        const created = await pb.collection('orders').create({ ...payload, owner: user?.id })
        orderId = created.id
        if (!form.code) {
          await pb.collection('orders').update(orderId!, {
            code: `PED-${String(created.id).slice(-5).toUpperCase()}`,
          })
        }
      }

      for (const i of valid) {
        await pb.collection('order_items').create({
          order: orderId,
          owner: user?.id,
          product: i.product || null,
          description: i.description || null,
          size: i.size || null,
          color: i.color || null,
          qty: Number(i.qty),
          unit_price: i.unit_price ? Number(i.unit_price) : 0,
        })
      }

      setOpen(false)
      await reload()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function removeOrder(o: Order) {
    if (!window.confirm(`Excluir o pedido ${o.code || ''}?`)) return
    try {
      await pb.collection('orders').delete(o.id)
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  async function removeItem(item: OrderItem) {
    if (!window.confirm('Remover este item do pedido?')) return
    try {
      await pb.collection('order_items').delete(item.id)
      const rest = editingItems.filter((i) => i.id !== item.id)
      setEditingItems(rest)
      const total = rest.reduce((s, i) => s + (i.qty || 0) * (i.unit_price || 0), 0)
      if (form.id) await pb.collection('orders').update(form.id, { total })
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Pedidos"
        subtitle={`${orders.length} pedidos registrados`}
        action={{ label: 'Novo pedido', onClick: openNew }}
      />

      <div className="w-56">
        <NativeSelect
          value={statusFilter}
          onChange={setStatusFilter}
          options={ORDER_STATUS}
          placeholder="Todos os status"
        />
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : visible.length === 0 ? (
        <Empty>
          {orders.length === 0
            ? 'Nenhum pedido ainda. Registre o primeiro para acompanhar produção e entrega.'
            : 'Nenhum pedido com esse status.'}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          {visible.map((o) => (
            <Row key={o.id}>
              <div className="min-w-0 flex-1" onClick={() => openEdit(o)}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{o.code || 'Sem código'}</p>
                  <Pill
                    label={labelOf(ORDER_STATUS, o.status)}
                    className={chipOf(ORDER_STATUS, o.status)}
                  />
                  {o.channel ? (
                    <span className="text-xs text-muted-foreground">
                      {labelOf(CHANNELS, o.channel)}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {o.expand?.contact?.name || 'Cliente'} · pedido em {fmtDate(o.placed_at)} ·
                  entrega {fmtDate(o.delivery_at)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-semibold">{brl(totalOf(o))}</p>
                {o.discount ? (
                  <p className="text-xs text-muted-foreground">desc. {brl(o.discount)}</p>
                ) : null}
              </div>
              <button
                onClick={() => removeOrder(o)}
                className="rounded-md p-2 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                title="Excluir"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </Row>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{form.id ? 'Editar pedido' : 'Novo pedido'}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Cliente">
              <NativeSelect
                value={form.contact}
                onChange={(v) => setForm({ ...form, contact: v })}
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="Selecione o cliente"
              />
            </Field>
            <Field label="Status">
              <NativeSelect
                value={form.status}
                onChange={(v) => setForm({ ...form, status: v })}
                options={ORDER_STATUS}
              />
            </Field>
            <Field label="Canal de venda">
              <NativeSelect
                value={form.channel}
                onChange={(v) => setForm({ ...form, channel: v })}
                options={CHANNELS}
              />
            </Field>
            <Field label="Código do pedido" hint="Gerado automaticamente se ficar em branco.">
              <Input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="PED-00001"
              />
            </Field>
            <Field label="Data do pedido">
              <Input
                type="date"
                value={form.placed_at}
                onChange={(e) => setForm({ ...form, placed_at: e.target.value })}
              />
            </Field>
            <Field label="Entrega prevista">
              <Input
                type="date"
                value={form.delivery_at}
                onChange={(e) => setForm({ ...form, delivery_at: e.target.value })}
              />
            </Field>
            <Field label="Segmento" hint="Varejo ou atacado. O recebível herda este campo.">
              <NativeSelect
                value={form.segmento}
                onChange={(v) => setForm({ ...form, segmento: v })}
                options={[
                  { value: 'varejo', label: 'Varejo' },
                  { value: 'atacado', label: 'Atacado' },
                  { value: 'outro', label: 'Outro' },
                ]}
              />
            </Field>
            <Field
              label="Forma de pagamento"
              hint="Sem forma vigente na data do pedido, o recebível não é gerado."
            >
              <NativeSelect
                value={form.forma_pagamento_id}
                onChange={(v) => setForm({ ...form, forma_pagamento_id: v })}
                options={formas.map((f) => ({
                  value: f.id,
                  label: `${f.nome}${f.taxa_pct != null ? ` (${f.taxa_pct}%)` : ''}`,
                }))}
                placeholder="Escolha a forma"
              />
            </Field>
            <Field
              label="Parcelas"
              hint="Precisa existir taxa para este número de parcelas na forma escolhida."
            >
              <Input
                type="number"
                min={1}
                value={form.parcelas}
                onChange={(e) => setForm({ ...form, parcelas: e.target.value })}
              />
            </Field>
          </div>

          {editingItems.length > 0 ? (
            <div className="rounded-lg border">
              <p className="border-b bg-slate-50 px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Itens já registrados
              </p>
              {editingItems.map((i) => (
                <div
                  key={i.id}
                  className="flex items-center justify-between gap-3 border-b px-3 py-2 text-sm last:border-0"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {i.qty}× {i.description || i.expand?.product?.name || 'Item'}
                    {i.size ? ` · ${i.size}` : ''}
                    {i.color ? ` · ${i.color}` : ''}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {brl((i.qty || 0) * (i.unit_price || 0))}
                  </span>
                  <button
                    onClick={() => removeItem(i)}
                    className="text-muted-foreground hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Adicionar itens
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setForm((f) => ({ ...f, items: [...f.items, newItem()] }))}
              >
                <Plus className="h-4 w-4" /> Item
              </Button>
            </div>

            {form.items.map((item) => (
              <div key={item.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <NativeSelect
                    value={item.product}
                    onChange={(v) => {
                      const p = products.find((x) => x.id === v)
                      patchItem(item.key, {
                        product: v,
                        description: p?.name ?? item.description,
                        unit_price: p?.price ? String(p.price) : item.unit_price,
                      })
                    }}
                    options={products.map((p) => ({
                      value: p.id,
                      label: p.sku ? `${p.name} (${p.sku})` : p.name,
                    }))}
                    placeholder="Produto do catálogo"
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    value={item.description}
                    onChange={(e) => patchItem(item.key, { description: e.target.value })}
                    placeholder="Descrição"
                  />
                </div>
                <div className="sm:col-span-1">
                  <NativeSelect
                    value={item.size}
                    onChange={(v) => patchItem(item.key, { size: v })}
                    options={[...SIZES, 'unico'].map((s) => ({ value: s, label: s.toUpperCase() }))}
                    placeholder="Tam."
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    value={item.color}
                    onChange={(e) => patchItem(item.key, { color: e.target.value })}
                    placeholder="Cor"
                  />
                </div>
                <div className="sm:col-span-1">
                  <Input
                    type="number"
                    min={1}
                    value={item.qty}
                    onChange={(e) => patchItem(item.key, { qty: e.target.value })}
                    placeholder="Qtd"
                  />
                </div>
                <div className="sm:col-span-1">
                  <Input
                    type="number"
                    step="0.01"
                    value={item.unit_price}
                    onChange={(e) => patchItem(item.key, { unit_price: e.target.value })}
                    placeholder="R$"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Desconto (R$)</span>
              <Input
                type="number"
                step="0.01"
                value={form.discount}
                onChange={(e) => setForm({ ...form, discount: e.target.value })}
                className="h-8 w-28"
              />
            </div>
            <p className="font-semibold">Total: {brl(draftTotal - (Number(form.discount) || 0))}</p>
          </div>

          <Field label="Observações">
            <textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              rows={2}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </Field>

          {error ? <p className="text-sm text-rose-600">{error}</p> : null}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar pedido'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
