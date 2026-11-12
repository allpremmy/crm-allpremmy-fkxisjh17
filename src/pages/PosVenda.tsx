import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth } from '@/lib/auth'
import {
  AFTER_KIND,
  AFTER_STATUS,
  chipOf,
  fmtDate,
  labelOf,
  todayInput,
  type AfterSale,
  type Order,
} from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, Field, NativeSelect, PageTitle, Pill, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type FormState = {
  id?: string
  order: string
  contact: string
  kind: string
  status: string
  reason: string
  resolution: string
  opened_at: string
  resolved_at: string
}

const EMPTY: FormState = {
  order: '',
  contact: '',
  kind: 'troca',
  status: 'aberto',
  reason: '',
  resolution: '',
  opened_at: todayInput(),
  resolved_at: '',
}

export default function PosVenda() {
  const { user } = useAuth()
  const { items, loading, reload } = useList<AfterSale>('after_sales', {
    sort: '-created',
    expand: 'order,contact',
  })
  const { items: orders } = useList<Order>('orders', { sort: '-created', expand: 'contact' })
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const visible = useMemo(
    () => (status ? items.filter((i) => i.status === status) : items),
    [items, status],
  )
  const abertos = items.filter((i) => i.status === 'aberto' || i.status === 'em_analise').length

  function openNew() {
    setForm(EMPTY)
    setError('')
    setOpen(true)
  }

  function openEdit(a: AfterSale) {
    setForm({
      id: a.id,
      order: a.order ?? '',
      contact: a.contact ?? '',
      kind: a.kind ?? 'troca',
      status: a.status ?? 'aberto',
      reason: a.reason ?? '',
      resolution: a.resolution ?? '',
      opened_at: a.opened_at ? a.opened_at.slice(0, 10) : '',
      resolved_at: a.resolved_at ? a.resolved_at.slice(0, 10) : '',
    })
    setError('')
    setOpen(true)
  }

  async function save() {
    if (!form.order) {
      setError('Escolha o pedido relacionado.')
      return
    }
    setSaving(true)
    setError('')
    const { id, ...rest } = form
    const payload: Record<string, any> = {
      ...rest,
      contact: form.contact || null,
      opened_at: form.opened_at || null,
      resolved_at: form.resolved_at || null,
    }
    try {
      if (id) await pb.collection('after_sales').update(id, payload)
      else await pb.collection('after_sales').create({ ...payload, owner: user?.id })
      setOpen(false)
      await reload()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove(a: AfterSale) {
    if (!window.confirm('Excluir este registro de pós-venda?')) return
    try {
      await pb.collection('after_sales').delete(a.id)
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Pós-venda e trocas"
        subtitle={`${items.length} registros · ${abertos} em aberto`}
        action={{ label: 'Novo registro', onClick: openNew }}
      />

      <div className="w-56">
        <NativeSelect
          value={status}
          onChange={setStatus}
          options={AFTER_STATUS}
          placeholder="Todos os status"
        />
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : visible.length === 0 ? (
        <Empty>
          {items.length === 0
            ? 'Nenhuma troca ou devolução registrada. Use quando o cliente voltar com um pedido.'
            : 'Nenhum registro com esse status.'}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          {visible.map((a) => (
            <Row key={a.id}>
              <div className="min-w-0 flex-1" onClick={() => openEdit(a)}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{labelOf(AFTER_KIND, a.kind)}</p>
                  <Pill
                    label={labelOf(AFTER_STATUS, a.status)}
                    className={chipOf(AFTER_STATUS, a.status)}
                  />
                  <span className="text-xs text-muted-foreground">
                    {a.expand?.order?.code || 'Pedido'}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {a.expand?.contact?.name || a.expand?.order?.expand?.contact?.name || 'Cliente'} ·{' '}
                  {a.reason || 'Sem motivo informado'}
                </p>
              </div>
              <div className="hidden text-right text-xs text-muted-foreground sm:block">
                <p>Aberto {fmtDate(a.opened_at)}</p>
                <p>Resolvido {fmtDate(a.resolved_at)}</p>
              </div>
              <button
                onClick={() => remove(a)}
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
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form.id ? 'Editar registro' : 'Novo registro de pós-venda'}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Pedido" className="sm:col-span-2">
              <NativeSelect
                value={form.order}
                onChange={(v) => {
                  const o = orders.find((x) => x.id === v)
                  setForm({ ...form, order: v, contact: o?.contact ?? form.contact })
                }}
                options={orders.map((o) => ({
                  value: o.id,
                  label: `${o.code || 'Pedido'} — ${o.expand?.contact?.name || 'cliente'}`,
                }))}
                placeholder="Selecione o pedido"
              />
            </Field>
            <Field label="Tipo">
              <NativeSelect
                value={form.kind}
                onChange={(v) => setForm({ ...form, kind: v })}
                options={AFTER_KIND}
              />
            </Field>
            <Field label="Status">
              <NativeSelect
                value={form.status}
                onChange={(v) => setForm({ ...form, status: v })}
                options={AFTER_STATUS}
              />
            </Field>
            <Field label="Abertura">
              <Input
                type="date"
                value={form.opened_at}
                onChange={(e) => setForm({ ...form, opened_at: e.target.value })}
              />
            </Field>
            <Field label="Resolução">
              <Input
                type="date"
                value={form.resolved_at}
                onChange={(e) => setForm({ ...form, resolved_at: e.target.value })}
              />
            </Field>
            <Field label="Motivo" className="sm:col-span-2">
              <Input
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="Tamanho não serviu, cor diferente, defeito na costura…"
              />
            </Field>
            <Field label="Como foi resolvido" className="sm:col-span-2">
              <textarea
                value={form.resolution}
                onChange={(e) => setForm({ ...form, resolution: e.target.value })}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </Field>
          </div>

          {error ? <p className="text-sm text-rose-600">{error}</p> : null}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
