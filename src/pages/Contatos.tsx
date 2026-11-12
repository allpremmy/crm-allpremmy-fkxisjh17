import { useMemo, useState } from 'react'
import { MessageCircle, Search, Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth } from '@/lib/auth'
import {
  CONTACT_KIND,
  CHANNELS,
  SEGMENTS,
  type Contact,
  labelOf,
  whatsappLink,
  fmtDate,
} from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, Field, NativeSelect, PageTitle, Pill, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type FormState = {
  id?: string
  name: string
  phone: string
  email: string
  doc: string
  company: string
  kind: string
  source: string
  segment: string
  city: string
  state: string
  notes: string
}

const EMPTY: FormState = {
  name: '',
  phone: '',
  email: '',
  doc: '',
  company: '',
  kind: 'pessoa_fisica',
  source: '',
  segment: '',
  city: '',
  state: '',
  notes: '',
}

export default function Contatos() {
  const { user } = useAuth()
  const { items, loading, reload } = useList<Contact>('contacts', { sort: '-created' })
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return items.filter((c) => {
      if (kind && c.kind !== kind) return false
      if (!term) return true
      return [c.name, c.phone, c.email, c.company, c.city]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term))
    })
  }, [items, q, kind])

  function openNew() {
    setForm(EMPTY)
    setError('')
    setOpen(true)
  }

  function openEdit(c: Contact) {
    setForm({
      id: c.id,
      name: c.name ?? '',
      phone: c.phone ?? '',
      email: c.email ?? '',
      doc: c.doc ?? '',
      company: c.company ?? '',
      kind: c.kind ?? 'pessoa_fisica',
      source: c.source ?? '',
      segment: c.segment ?? '',
      city: c.city ?? '',
      state: c.state ?? '',
      notes: c.notes ?? '',
    })
    setError('')
    setOpen(true)
  }

  async function save() {
    if (!form.name.trim()) {
      setError('Informe o nome do contato.')
      return
    }
    setSaving(true)
    setError('')
    const { id, ...data } = form
    try {
      if (id) await pb.collection('contacts').update(id, data)
      else await pb.collection('contacts').create({ ...data, owner: user?.id })
      setOpen(false)
      await reload()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove(c: Contact) {
    if (!window.confirm(`Excluir o contato ${c.name}?`)) return
    try {
      await pb.collection('contacts').delete(c.id)
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Contatos"
        subtitle={`${items.length} contatos cadastrados · clientes e lojas de revenda`}
        action={{ label: 'Novo contato', onClick: openNew }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nome, telefone, e-mail, empresa…"
            className="pl-9"
          />
        </div>
        <div className="w-52">
          <NativeSelect
            value={kind}
            onChange={setKind}
            options={CONTACT_KIND}
            placeholder="Todos os tipos"
          />
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : filtered.length === 0 ? (
        <Empty>
          {items.length === 0
            ? 'Nenhum contato ainda. Cadastre o primeiro cliente ou loja.'
            : 'Nenhum contato encontrado com esse filtro.'}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          {filtered.map((c) => {
            const wa = whatsappLink(c.phone)
            return (
              <Row key={c.id}>
                <div className="min-w-0 flex-1" onClick={() => openEdit(c)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{c.name}</p>
                    <Pill
                      label={labelOf(CONTACT_KIND, c.kind)}
                      className={
                        c.kind === 'loja_revenda'
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'bg-slate-100 text-slate-700'
                      }
                    />
                    {c.source ? (
                      <span className="text-xs text-muted-foreground">
                        via {labelOf(CHANNELS, c.source)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {[c.phone, c.email, c.company, c.city].filter(Boolean).join(' · ') ||
                      'Sem dados de contato'}
                  </p>
                </div>
                <span className="hidden text-xs text-muted-foreground sm:block">
                  {fmtDate(c.created)}
                </span>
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
                <button
                  onClick={() => remove(c)}
                  className="rounded-md p-2 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                  title="Excluir"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </Row>
            )
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form.id ? 'Editar contato' : 'Novo contato'}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" className="sm:col-span-2">
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Nome completo ou nome da loja"
              />
            </Field>
            <Field label="Tipo">
              <NativeSelect
                value={form.kind}
                onChange={(v) => setForm({ ...form, kind: v })}
                options={CONTACT_KIND}
              />
            </Field>
            <Field label="Origem">
              <NativeSelect
                value={form.source}
                onChange={(v) => setForm({ ...form, source: v })}
                options={CHANNELS}
              />
            </Field>
            <Field label="Interesse">
              <NativeSelect
                value={form.segment}
                onChange={(v) => setForm({ ...form, segment: v })}
                options={SEGMENTS}
              />
            </Field>
            <Field label="WhatsApp / telefone">
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="(11) 90000-0000"
              />
            </Field>
            <Field label="E-mail">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="cliente@email.com"
              />
            </Field>
            <Field label="CPF / CNPJ">
              <Input
                value={form.doc}
                onChange={(e) => setForm({ ...form, doc: e.target.value })}
                placeholder="Somente números"
              />
            </Field>
            <Field label="Empresa / loja">
              <Input
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
              />
            </Field>
            <Field label="Cidade">
              <Input
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
              />
            </Field>
            <Field label="UF">
              <Input
                value={form.state}
                maxLength={2}
                onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })}
                placeholder="SP"
              />
            </Field>
            <Field label="Observações" className="sm:col-span-2">
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                rows={3}
                placeholder="Medidas, preferências, histórico…"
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
              {saving ? 'Salvando…' : 'Salvar contato'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
