import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Clock, Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth, type AuthUser } from '@/lib/auth'
import {
  STAGES,
  OPEN_STAGES,
  CHANNELS,
  SEGMENTS,
  LOSS_REASONS,
  brl,
  fmtDate,
  hoursInStage,
  labelOf,
  scoreBand,
  todayInput,
  type Contact,
  type Deal,
} from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, Field, NativeSelect, PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { cn } from '@/lib/utils'

type FormState = {
  id?: string
  title: string
  contact: string
  owner: string
  value: string
  channel: string
  segment: string
  stage: string
  score_fit: string
  score_intent: string
  expected_close: string
  next_action_at: string
  notes: string
  loss_reason: string
}

const EMPTY: FormState = {
  title: '',
  contact: '',
  owner: '',
  value: '',
  channel: '',
  segment: '',
  stage: 'novo',
  score_fit: '',
  score_intent: '',
  expected_close: '',
  next_action_at: '',
  notes: '',
  loss_reason: '',
}

export default function Funil() {
  const { user, isAdmin } = useAuth()
  const {
    items: deals,
    loading,
    reload,
  } = useList<Deal>('deals', {
    sort: '-created',
    expand: 'contact',
  })
  const { items: contacts } = useList<Contact>('contacts', { sort: 'name' })
  const { items: team } = useList<AuthUser>('users', { sort: 'name', skip: !isAdmin })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [hideClosed, setHideClosed] = useState(false)

  const columns = useMemo(() => {
    const visible = hideClosed ? STAGES.filter((s) => OPEN_STAGES.includes(s.value)) : STAGES
    return visible.map((stage) => ({
      ...stage,
      deals: deals.filter((d) => (d.stage || 'novo') === stage.value),
    }))
  }, [deals, hideClosed])

  function openNew() {
    setForm({ ...EMPTY, expected_close: todayInput(), owner: user?.id ?? '' })
    setError('')
    setOpen(true)
  }

  function openEdit(d: Deal) {
    setForm({
      id: d.id,
      title: d.title ?? '',
      contact: d.contact ?? '',
      owner: d.owner ?? '',
      value: d.value ? String(d.value) : '',
      channel: d.channel ?? '',
      segment: d.segment ?? '',
      stage: d.stage ?? 'novo',
      score_fit: d.score_fit ? String(d.score_fit) : '',
      score_intent: d.score_intent ? String(d.score_intent) : '',
      expected_close: d.expected_close ? d.expected_close.slice(0, 10) : '',
      next_action_at: d.next_action_at ? d.next_action_at.slice(0, 10) : '',
      notes: d.notes ?? '',
      loss_reason: d.loss_reason ?? '',
    })
    setError('')
    setOpen(true)
  }

  async function save() {
    if (!form.title.trim()) {
      setError('Dê um título à oportunidade (ex.: Camisa social — João).')
      return
    }
    if (!form.contact) {
      setError('Selecione o contato desta oportunidade.')
      return
    }
    if (form.stage === 'perdido' && !form.loss_reason.trim()) {
      setError('Motivo de perda é obrigatório para marcar como perdido.')
      return
    }
    setSaving(true)
    setError('')
    const { id, contact, owner, ...rest } = form
    const fit = Number(form.score_fit) || 0
    const intent = Number(form.score_intent) || 0
    const payload: Record<string, any> = {
      ...rest,
      value: form.value ? Number(form.value) : 0,
      contact,
      owner: owner || user?.id,
      score_fit: fit,
      score_intent: intent,
      score: Math.min(100, fit + intent),
      expected_close: form.expected_close || null,
      next_action_at: form.next_action_at || null,
    }
    if (form.stage !== 'perdido') payload.loss_reason = ''
    try {
      if (id) await pb.collection('deals').update(id, payload)
      else await pb.collection('deals').create(payload)
      setOpen(false)
      await reload()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function move(d: Deal, dir: -1 | 1) {
    const idx = STAGES.findIndex((s) => s.value === (d.stage || 'novo'))
    const next = STAGES[idx + dir]
    if (!next) return
    await setStage(d, next.value)
  }

  async function setStage(d: Deal, stage: string) {
    if (stage === 'perdido' && !d.loss_reason) {
      openEdit({ ...d, stage })
      setError('Motivo de perda é obrigatório para marcar como perdido.')
      return
    }
    try {
      await pb.collection('deals').update(d.id, { stage })
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  async function remove(d: Deal) {
    if (!window.confirm(`Excluir a oportunidade "${d.title}"?`)) return
    try {
      await pb.collection('deals').delete(d.id)
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  const totalOpen = deals
    .filter((d) => OPEN_STAGES.includes(d.stage || 'novo'))
    .reduce((sum, d) => sum + (d.value || 0), 0)

  const lateCount = deals.filter((d) => {
    const stage = STAGES.find((s) => s.value === (d.stage || 'novo'))
    if (!stage || !stage.sla) return false
    return hoursInStage(d) > stage.sla
  }).length

  return (
    <div className="space-y-5">
      <PageTitle
        title="Funil de vendas"
        subtitle={`${deals.length} oportunidades · ${brl(totalOpen)} em negociação${lateCount ? ` · ${lateCount} fora do SLA` : ''}`}
        action={{ label: 'Nova oportunidade', onClick: openNew }}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={hideClosed}
            onChange={(e) => setHideClosed(e.target.checked)}
            className="h-4 w-4"
          />
          Ocultar ganhas e perdidas
        </label>
        <p className="text-xs text-muted-foreground">
          Cada etapa tem critério de saída e SLA — o relógio marca o tempo parado.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : deals.length === 0 ? (
        <Empty>Nenhuma oportunidade ainda. Crie a primeira e mova pelo funil.</Empty>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 pb-2">
          <div className="flex min-w-max gap-3">
            {columns.map((col) => {
              const sum = col.deals.reduce((s, d) => s + (d.value || 0), 0)
              return (
                <div key={col.value} className="w-72 shrink-0">
                  <div className="mb-2 px-1">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className={cn('h-2 w-2 rounded-full', col.chip.split(' ')[0])} />
                        <p className="text-sm font-semibold">{col.label}</p>
                        <span className="text-xs text-muted-foreground">{col.deals.length}</span>
                      </div>
                      <span className="text-xs text-muted-foreground">{brl(sum)}</span>
                    </div>
                    <p className="mt-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                      Sai quando: {col.exit}
                      {col.slaText !== '—' ? ` · SLA ${col.slaText}` : ''}
                    </p>
                  </div>
                  <div className="space-y-2 rounded-xl bg-slate-100/70 p-2">
                    {col.deals.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">Vazio</p>
                    ) : (
                      col.deals.map((d) => {
                        const hours = hoursInStage(d)
                        const late = col.sla > 0 && hours > col.sla
                        const band = scoreBand(d.score)
                        return (
                          <div
                            key={d.id}
                            className={cn(
                              'rounded-lg border bg-white p-3 shadow-sm',
                              late && 'border-l-4 border-l-rose-400',
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                onClick={() => openEdit(d)}
                                className="text-left text-sm font-medium leading-snug hover:underline"
                              >
                                {d.title}
                              </button>
                              <button
                                onClick={() => remove(d)}
                                className="text-muted-foreground hover:text-rose-600"
                                title="Excluir"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {d.expand?.contact?.name || 'Sem contato'}
                              {d.segment ? ` · ${labelOf(SEGMENTS, d.segment)}` : ''}
                              {isAdmin && d.owner
                                ? ` · ${team.find((t) => t.id === d.owner)?.name || 'equipe'}`
                                : ''}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <Pill label={brl(d.value)} className="bg-slate-900 text-white" />
                              {typeof d.score === 'number' && d.score > 0 ? (
                                <Pill label={`${d.score} · ${band.label}`} className={band.chip} />
                              ) : null}
                              {d.channel ? (
                                <Pill
                                  label={labelOf(CHANNELS, d.channel)}
                                  className="bg-slate-100 text-slate-600"
                                />
                              ) : null}
                            </div>
                            {d.stage === 'perdido' && d.loss_reason ? (
                              <p className="mt-2 rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
                                {d.loss_reason}
                              </p>
                            ) : null}
                            <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                              <span
                                className={cn(
                                  'flex items-center gap-1',
                                  late && 'font-medium text-rose-600',
                                )}
                              >
                                <Clock className="h-3 w-3" />
                                {hours}h na etapa
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() => move(d, -1)}
                                  className="rounded p-1 hover:bg-slate-100"
                                  title="Voltar etapa"
                                >
                                  <ChevronLeft className="h-3.5 w-3.5" />
                                </button>
                                <select
                                  value={d.stage || 'novo'}
                                  onChange={(e) => setStage(d, e.target.value)}
                                  className="rounded border bg-white px-1 py-0.5 text-[11px]"
                                >
                                  {STAGES.map((s) => (
                                    <option key={s.value} value={s.value}>
                                      {s.label}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  onClick={() => move(d, 1)}
                                  className="rounded p-1 hover:bg-slate-100"
                                  title="Avançar etapa"
                                >
                                  <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                            {d.next_action_at ? (
                              <p className="mt-1 text-[11px] text-slate-500">
                                Próxima ação: {fmtDate(d.next_action_at)}
                              </p>
                            ) : null}
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form.id ? 'Editar oportunidade' : 'Nova oportunidade'}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Título" className="sm:col-span-2">
              <Input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ex.: Camisa social — João Silva"
              />
            </Field>
            <Field label="Contato">
              <NativeSelect
                value={form.contact}
                onChange={(v) => setForm({ ...form, contact: v })}
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="Selecione o contato"
              />
            </Field>
            <Field label="Responsável">
              {isAdmin ? (
                <NativeSelect
                  value={form.owner}
                  onChange={(v) => setForm({ ...form, owner: v })}
                  options={team.map((t) => ({ value: t.id, label: t.name || t.email }))}
                  placeholder="Sem responsável"
                />
              ) : (
                <Input value={user?.name || user?.email || ''} readOnly />
              )}
            </Field>
            <Field label="Etapa">
              <NativeSelect
                value={form.stage}
                onChange={(v) => setForm({ ...form, stage: v })}
                options={STAGES}
              />
            </Field>
            <Field label="Segmento">
              <NativeSelect
                value={form.segment}
                onChange={(v) => setForm({ ...form, segment: v })}
                options={SEGMENTS}
              />
            </Field>
            <Field label="Valor (R$)">
              <Input
                type="number"
                step="0.01"
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
                placeholder="0,00"
              />
            </Field>
            <Field label="Canal">
              <NativeSelect
                value={form.channel}
                onChange={(v) => setForm({ ...form, channel: v })}
                options={CHANNELS}
              />
            </Field>
            <Field label="Previsão de fechamento">
              <Input
                type="date"
                value={form.expected_close}
                onChange={(e) => setForm({ ...form, expected_close: e.target.value })}
              />
            </Field>
            <Field label="Fit (0–50)" hint="Segmento, ticket, cidade/entrega, histórico de compra.">
              <Input
                type="number"
                min={0}
                max={50}
                value={form.score_fit}
                onChange={(e) => setForm({ ...form, score_fit: e.target.value })}
              />
            </Field>
            <Field
              label="Intenção (0–50)"
              hint="Respondeu, pediu preço, tamanho, foto, data, presente."
            >
              <Input
                type="number"
                min={0}
                max={50}
                value={form.score_intent}
                onChange={(e) => setForm({ ...form, score_intent: e.target.value })}
              />
            </Field>
            <Field label="Próxima ação em">
              <Input
                type="date"
                value={form.next_action_at}
                onChange={(e) => setForm({ ...form, next_action_at: e.target.value })}
              />
            </Field>
            <Field label="Score total" className="sm:col-span-2">
              <p className="text-sm">
                <span className="text-lg font-semibold">
                  {Math.min(100, (Number(form.score_fit) || 0) + (Number(form.score_intent) || 0))}
                </span>{' '}
                <span className="text-muted-foreground">
                  ·{' '}
                  {
                    scoreBand((Number(form.score_fit) || 0) + (Number(form.score_intent) || 0))
                      .label
                  }{' '}
                  —{' '}
                  {
                    scoreBand((Number(form.score_fit) || 0) + (Number(form.score_intent) || 0))
                      .action
                  }
                </span>
              </p>
            </Field>
            {form.stage === 'perdido' ? (
              <Field label="Motivo da perda (obrigatório)" className="sm:col-span-2">
                <NativeSelect
                  value={form.loss_reason}
                  onChange={(v) => setForm({ ...form, loss_reason: v })}
                  options={LOSS_REASONS}
                  placeholder="Selecione o motivo"
                />
              </Field>
            ) : null}
            <Field label="Observações" className="sm:col-span-2">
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
              {saving ? 'Salvando…' : 'Salvar'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
