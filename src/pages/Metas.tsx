import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { brl, monthInput, monthlyGoalLabel, type Goal, type Order } from '@/lib/crm'
import { useAuth, type AuthUser } from '@/lib/auth'
import { useList as useUsers } from '@/lib/useList'
import { NativeSelect } from '@/components/ui-kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, Field, PageTitle, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type FormState = {
  id?: string
  period: string
  owner: string
  target_amount: string
  commission_pct: string
  notes: string
}

const EMPTY = (): FormState => ({
  period: monthInput(),
  owner: '',
  target_amount: '',
  commission_pct: '',
  notes: '',
})

function periodLabel(period: string) {
  return monthlyGoalLabel(period)
}

export default function Metas() {
  const { user, isAdmin } = useAuth()
  const { items, loading, reload } = useList<Goal>('goals', { sort: '-period' })
  const { items: orders } = useList<Order>('orders', { sort: '-placed_at' })
  const { items: team } = useUsers<AuthUser>('users', { sort: 'name', skip: !isAdmin })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // realizado por dono da meta + mês (admin vê a meta de cada vendedor isoladamente)
  const realizedByPeriod = useMemo(() => {
    const map: Record<string, number> = {}
    for (const o of orders) {
      if (o.status === 'cancelado' || o.status === 'rascunho') continue
      const ref = o.placed_at || o.created
      if (!ref) continue
      const key = `${o.owner || 'sem-dono'}|${ref.slice(0, 7)}`
      map[key] = (map[key] || 0) + Math.max(0, (o.total || 0) - (o.discount || 0))
    }
    return map
  }, [orders])

  const doneFor = (g: Goal) =>
    realizedByPeriod[`${g.owner || user?.id || 'sem-dono'}|${g.period}`] || 0

  const nameOf = (id?: string) => {
    if (!id) return '—'
    if (id === user?.id) return `${user?.name || user?.email} (você)`
    const u = team.find((t) => t.id === id)
    return u?.name || u?.email || '—'
  }

  function openNew() {
    setForm({ ...EMPTY(), owner: user?.id ?? '' })
    setError('')
    setOpen(true)
  }

  function openEdit(g: Goal) {
    setForm({
      id: g.id,
      period: g.period ?? monthInput(),
      owner: g.owner ?? '',
      target_amount: g.target_amount ? String(g.target_amount) : '',
      commission_pct: g.commission_pct ? String(g.commission_pct) : '',
      notes: g.notes ?? '',
    })
    setError('')
    setOpen(true)
  }

  async function save() {
    if (!/^\d{4}-\d{2}$/.test(form.period)) {
      setError('Escolha o mês da meta.')
      return
    }
    setSaving(true)
    setError('')
    const { id, ...rest } = form
    const payload: Record<string, any> = {
      ...rest,
      owner: form.owner || user?.id,
      target_amount: form.target_amount ? Number(form.target_amount) : 0,
      commission_pct: form.commission_pct ? Number(form.commission_pct) : 0,
    }
    try {
      if (id) await pb.collection('goals').update(id, payload)
      else await pb.collection('goals').create(payload)
      setOpen(false)
      await reload()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove(g: Goal) {
    if (!window.confirm(`Excluir a meta de ${periodLabel(g.period)}?`)) return
    try {
      await pb.collection('goals').delete(g.id)
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Metas e comissões"
        subtitle="Acompanhe a meta do mês e o que já foi realizado"
        action={{ label: 'Nova meta', onClick: openNew }}
      />

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : items.length === 0 ? (
        <Empty>
          Nenhuma meta definida. Crie a meta de faturamento do mês para acompanhar no painel.
        </Empty>
      ) : (
        <div className="space-y-3">
          {items.map((g) => {
            const done = doneFor(g)
            const target = g.target_amount || 0
            const pct = target > 0 ? Math.min(100, Math.round((done / target) * 100)) : 0
            return (
              <div key={g.id} className="rounded-xl border bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium capitalize">{periodLabel(g.period)}</p>
                    <p className="text-xs text-muted-foreground">
                      {isAdmin ? `${nameOf(g.owner)} · ` : ''}Meta {brl(target)} · realizado{' '}
                      {brl(done)}
                      {g.commission_pct ? ` · comissão ${g.commission_pct}%` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{pct}%</span>
                    <Button variant="ghost" size="sm" onClick={() => openEdit(g)}>
                      Editar
                    </Button>
                    <button
                      onClick={() => remove(g)}
                      className="rounded-md p-2 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={pct >= 100 ? 'h-full bg-emerald-500' : 'h-full bg-slate-900'}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {g.notes ? <p className="mt-2 text-xs text-muted-foreground">{g.notes}</p> : null}
                {g.commission_pct ? (
                  <Row>
                    <p className="text-xs text-muted-foreground">
                      Comissão estimada sobre o realizado: {brl((done * g.commission_pct) / 100)}
                    </p>
                  </Row>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{form.id ? 'Editar meta' : 'Nova meta'}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Mês">
              <Input
                type="month"
                value={form.period}
                onChange={(e) => setForm({ ...form, period: e.target.value })}
              />
            </Field>
            {isAdmin ? (
              <Field label="Vendedor">
                <NativeSelect
                  value={form.owner}
                  onChange={(v) => setForm({ ...form, owner: v })}
                  options={team.map((t) => ({ value: t.id, label: t.name || t.email }))}
                  placeholder="Selecione"
                />
              </Field>
            ) : (
              <Field label="Vendedor">
                <Input value={user?.name || user?.email || ''} readOnly />
              </Field>
            )}
            <Field label="Meta de faturamento (R$)">
              <Input
                type="number"
                step="0.01"
                value={form.target_amount}
                onChange={(e) => setForm({ ...form, target_amount: e.target.value })}
                placeholder="50000"
              />
            </Field>
            <Field label="Comissão (%)" hint="Opcional, para equipe de vendas.">
              <Input
                type="number"
                step="0.1"
                value={form.commission_pct}
                onChange={(e) => setForm({ ...form, commission_pct: e.target.value })}
                placeholder="3"
              />
            </Field>
            <Field label="Observações" className="sm:col-span-2">
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                rows={2}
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
              {saving ? 'Salvando…' : 'Salvar meta'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
