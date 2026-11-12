import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth } from '@/lib/auth'
import {
  ACTIVITY_KIND,
  fmtDate,
  isOverdue,
  isToday,
  labelOf,
  todayInput,
  type Activity,
  type Contact,
  type Deal,
} from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, Field, NativeSelect, PageTitle, Pill, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { cn } from '@/lib/utils'

type FormState = {
  id?: string
  title: string
  kind: string
  contact: string
  deal: string
  due: string
  notes: string
}

const EMPTY = (): FormState => ({
  title: '',
  kind: 'tarefa',
  contact: '',
  deal: '',
  due: todayInput(),
  notes: '',
})

export default function Tarefas() {
  const { user } = useAuth()
  const { items, loading, reload } = useList<Activity>('activities', {
    sort: 'due',
    expand: 'contact,deal',
  })
  const { items: contacts } = useList<Contact>('contacts', { sort: 'name' })
  const { items: deals } = useList<Deal>('deals', { sort: '-created' })
  const [tab, setTab] = useState<'pendentes' | 'hoje' | 'atrasadas' | 'feitas'>('pendentes')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const visible = useMemo(() => {
    if (tab === 'feitas') return items.filter((a) => a.done)
    const pending = items.filter((a) => !a.done)
    if (tab === 'hoje') return pending.filter((a) => isToday(a.due))
    if (tab === 'atrasadas') return pending.filter((a) => isOverdue(a.due))
    return pending
  }, [items, tab])

  function openNew() {
    setForm(EMPTY())
    setError('')
    setOpen(true)
  }

  function openEdit(a: Activity) {
    setForm({
      id: a.id,
      title: a.title ?? '',
      kind: a.kind ?? 'tarefa',
      contact: a.contact ?? '',
      deal: a.deal ?? '',
      due: a.due ? a.due.slice(0, 10) : '',
      notes: a.notes ?? '',
    })
    setError('')
    setOpen(true)
  }

  async function save() {
    if (!form.title.trim()) {
      setError('Descreva a tarefa.')
      return
    }
    setSaving(true)
    setError('')
    const { id, ...rest } = form
    const payload: Record<string, any> = {
      ...rest,
      contact: form.contact || null,
      deal: form.deal || null,
      due: form.due || null,
    }
    try {
      if (id) await pb.collection('activities').update(id, payload)
      else await pb.collection('activities').create({ ...payload, owner: user?.id })
      setOpen(false)
      await reload()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function toggle(a: Activity) {
    try {
      await pb.collection('activities').update(a.id, { done: !a.done })
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  async function remove(a: Activity) {
    if (!window.confirm('Excluir esta tarefa?')) return
    try {
      await pb.collection('activities').delete(a.id)
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  const tabs: { key: typeof tab; label: string }[] = [
    { key: 'pendentes', label: 'Pendentes' },
    { key: 'hoje', label: 'Hoje' },
    { key: 'atrasadas', label: 'Atrasadas' },
    { key: 'feitas', label: 'Concluídas' },
  ]

  return (
    <div className="space-y-5">
      <PageTitle
        title="Tarefas e follow-ups"
        subtitle="Ligações, mensagens e visitas para não perder cliente"
        action={{ label: 'Nova tarefa', onClick: openNew }}
      />

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-xs font-medium',
              tab === t.key
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'bg-white text-slate-600 hover:bg-slate-50',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : visible.length === 0 ? (
        <Empty>Nada por aqui.</Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          {visible.map((a) => (
            <Row key={a.id}>
              <input
                type="checkbox"
                checked={!!a.done}
                onChange={() => toggle(a)}
                className="h-4 w-4"
              />
              <div className="min-w-0 flex-1" onClick={() => openEdit(a)}>
                <p className={cn('font-medium', a.done && 'line-through text-muted-foreground')}>
                  {a.title}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {labelOf(ACTIVITY_KIND, a.kind)}
                  {a.expand?.contact?.name ? ` · ${a.expand.contact.name}` : ''}
                  {a.expand?.deal?.title ? ` · ${a.expand.deal.title}` : ''}
                </p>
              </div>
              <Pill
                label={fmtDate(a.due)}
                className={
                  !a.done && isOverdue(a.due)
                    ? 'bg-rose-50 text-rose-700'
                    : 'bg-slate-100 text-slate-600'
                }
              />
              <button
                onClick={() => remove(a)}
                className="rounded-md p-2 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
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
            <DialogTitle>{form.id ? 'Editar tarefa' : 'Nova tarefa'}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="O que precisa ser feito" className="sm:col-span-2">
              <Input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ligar para confirmar tamanho"
              />
            </Field>
            <Field label="Tipo">
              <NativeSelect
                value={form.kind}
                onChange={(v) => setForm({ ...form, kind: v })}
                options={ACTIVITY_KIND}
              />
            </Field>
            <Field label="Vencimento">
              <Input
                type="date"
                value={form.due}
                onChange={(e) => setForm({ ...form, due: e.target.value })}
              />
            </Field>
            <Field label="Contato">
              <NativeSelect
                value={form.contact}
                onChange={(v) => setForm({ ...form, contact: v })}
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="Opcional"
              />
            </Field>
            <Field label="Oportunidade">
              <NativeSelect
                value={form.deal}
                onChange={(v) => setForm({ ...form, deal: v })}
                options={deals.map((d) => ({ value: d.id, label: d.title }))}
                placeholder="Opcional"
              />
            </Field>
            <Field label="Anotações" className="sm:col-span-2">
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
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
              {saving ? 'Salvando…' : 'Salvar tarefa'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
