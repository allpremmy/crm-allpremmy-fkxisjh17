import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { CATEGORIES, PRODUCT_SEGMENTS, SIZES, brl, labelOf, type Product } from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, Field, NativeSelect, PageTitle, Pill, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type FormState = {
  id?: string
  name: string
  sku: string
  category: string
  segment: string
  sizes: string[]
  colors: string
  price: string
  cost: string
  reorder_days: string
  active: boolean
  notes: string
}

const EMPTY: FormState = {
  name: '',
  sku: '',
  category: '',
  segment: 'vestuario',
  sizes: [],
  colors: '',
  price: '',
  cost: '',
  reorder_days: '',
  active: true,
  notes: '',
}

export default function Catalogo() {
  const { items, loading, reload } = useList<Product>('products', { sort: 'name' })
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!term) return items
    return items.filter((p) =>
      [p.name, p.sku, p.colors].filter(Boolean).some((v) => String(v).toLowerCase().includes(term)),
    )
  }, [items, q])

  function openNew() {
    setForm(EMPTY)
    setError('')
    setOpen(true)
  }

  function openEdit(p: Product) {
    setForm({
      id: p.id,
      name: p.name ?? '',
      sku: p.sku ?? '',
      category: p.category ?? '',
      segment: p.segment ?? 'vestuario',
      sizes: p.sizes ?? [],
      colors: p.colors ?? '',
      price: p.price ? String(p.price) : '',
      cost: p.cost ? String(p.cost) : '',
      reorder_days: p.reorder_days ? String(p.reorder_days) : '',
      active: p.active ?? true,
      notes: p.notes ?? '',
    })
    setError('')
    setOpen(true)
  }

  function toggleSize(size: string) {
    setForm((f) => ({
      ...f,
      sizes: f.sizes.includes(size) ? f.sizes.filter((s) => s !== size) : [...f.sizes, size],
    }))
  }

  async function save() {
    if (!form.name.trim()) {
      setError('Informe o nome da peça.')
      return
    }
    setSaving(true)
    setError('')
    const { id, ...rest } = form
    const payload: Record<string, any> = {
      ...rest,
      price: form.price ? Number(form.price) : 0,
      cost: form.cost ? Number(form.cost) : 0,
      reorder_days: form.reorder_days ? Number(form.reorder_days) : 0,
    }
    try {
      if (id) await pb.collection('products').update(id, payload)
      else await pb.collection('products').create(payload)
      setOpen(false)
      await reload()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove(p: Product) {
    if (!window.confirm(`Excluir "${p.name}" do catálogo?`)) return
    try {
      await pb.collection('products').delete(p.id)
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Catálogo"
        subtitle={`${items.length} peças cadastradas`}
        action={{ label: 'Nova peça', onClick: openNew }}
      />

      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar peça, SKU ou cor…"
        className="max-w-md"
      />

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : visible.length === 0 ? (
        <Empty>
          {items.length === 0
            ? 'Nenhuma peça no catálogo. Cadastre as peças que você vende.'
            : 'Nenhuma peça encontrada.'}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          {visible.map((p) => (
            <Row key={p.id}>
              <div className="min-w-0 flex-1" onClick={() => openEdit(p)}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{p.name}</p>
                  {p.category ? (
                    <Pill
                      label={labelOf(CATEGORIES, p.category)}
                      className="bg-slate-100 text-slate-700"
                    />
                  ) : null}
                  {p.segment === 'perfumaria' ? (
                    <Pill label="Perfumaria" className="bg-violet-50 text-violet-700" />
                  ) : null}
                  {p.active === false ? (
                    <Pill label="Inativo" className="bg-rose-50 text-rose-700" />
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {[p.sku, p.colors, p.sizes?.length ? `tam. ${p.sizes.join('/')}` : null]
                    .filter(Boolean)
                    .join(' · ') || 'Sem detalhes'}
                </p>
              </div>
              <p className="font-semibold">{brl(p.price)}</p>
              <button
                onClick={() => remove(p)}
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
            <DialogTitle>{form.id ? 'Editar peça' : 'Nova peça'}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" className="sm:col-span-2">
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Camisa social manga longa"
              />
            </Field>
            <Field label="SKU / referência">
              <Input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
            </Field>
            <Field label="Categoria">
              <NativeSelect
                value={form.category}
                onChange={(v) => setForm({ ...form, category: v })}
                options={CATEGORIES}
              />
            </Field>
            <Field label="Segmento">
              <NativeSelect
                value={form.segment}
                onChange={(v) => setForm({ ...form, segment: v })}
                options={PRODUCT_SEGMENTS}
              />
            </Field>
            <Field
              label="Recompra média (dias)"
              hint="Perfumaria costuma recomprar em 60–120 dias."
            >
              <Input
                type="number"
                min={0}
                value={form.reorder_days}
                onChange={(e) => setForm({ ...form, reorder_days: e.target.value })}
              />
            </Field>
            <Field label="Preço de venda (R$)">
              <Input
                type="number"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
              />
            </Field>
            <Field label="Custo (R$)">
              <Input
                type="number"
                step="0.01"
                value={form.cost}
                onChange={(e) => setForm({ ...form, cost: e.target.value })}
              />
            </Field>
            <Field label="Tamanhos" className="sm:col-span-2">
              <div className="flex flex-wrap gap-2">
                {SIZES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleSize(s)}
                    className={
                      form.sizes.includes(s)
                        ? 'rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white'
                        : 'rounded-md border px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50'
                    }
                  >
                    {s}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Cores" className="sm:col-span-2" hint="Separe por vírgula.">
              <Input
                value={form.colors}
                onChange={(e) => setForm({ ...form, colors: e.target.value })}
                placeholder="preto, branco, azul"
              />
            </Field>
            <Field label="Observações" className="sm:col-span-2">
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
                className="h-4 w-4"
              />
              Peça ativa (aparece nas opções de pedido)
            </label>
          </div>

          {error ? <p className="text-sm text-rose-600">{error}</p> : null}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar peça'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
