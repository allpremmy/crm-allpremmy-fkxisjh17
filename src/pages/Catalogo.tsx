import { useMemo, useState } from 'react'
import { DownloadCloud, Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth } from '@/lib/auth'
import {
  CATEGORIES,
  PRODUCT_SEGMENTS,
  SIZES,
  brl,
  fmtDate,
  labelOf,
  stockStatus,
  type Product,
} from '@/lib/crm'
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
  stock: string
  stock_min: string
  reorder_days: string
  active: boolean
  notes: string
  no_app: boolean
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
  stock: '',
  stock_min: '',
  reorder_days: '',
  active: true,
  notes: '',
  no_app: false,
}

export default function Catalogo() {
  const { isAdmin } = useAuth()
  const { items, loading, reload } = useList<Product>('products', { sort: 'name' })
  const [q, setQ] = useState('')
  const [segment, setSegment] = useState('')
  const [stockFilter, setStockFilter] = useState('')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState('')

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    return items.filter((p) => {
      if (segment && p.segment !== segment) return false
      if (stockFilter === 'baixo') {
        const st = stockStatus(p)
        if (st.label !== 'Baixo' && st.label !== 'Esgotado') return false
      }
      if (stockFilter === 'esgotado' && stockStatus(p).label !== 'Esgotado') return false
      if (!term) return true
      return [p.name, p.sku, p.colors]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term))
    })
  }, [items, q, segment, stockFilter])

  const lowCount = items.filter((p) => {
    const l = stockStatus(p).label
    return l === 'Baixo' || l === 'Esgotado'
  }).length
  const syncedAt = items
    .map((p) => p.tiny_synced_at || '')
    .filter(Boolean)
    .sort()
    .pop()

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
      stock: typeof p.stock === 'number' ? String(p.stock) : '',
      stock_min: p.stock_min ? String(p.stock_min) : '',
      reorder_days: p.reorder_days ? String(p.reorder_days) : '',
      active: p.active ?? true,
      notes: p.notes ?? '',
      no_app: (p as any).no_app ?? false,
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
      stock: form.stock ? Number(form.stock) : 0,
      stock_min: form.stock_min ? Number(form.stock_min) : 0,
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

  async function syncTiny() {
    setSyncing(true)
    setSyncMsg('')
    try {
      const res = await pb.send('/backend/v1/tiny/sync', { method: 'POST', body: { days: 365 } })
      setSyncMsg(
        `Tiny: ${res.created} novos, ${res.updated} atualizados${res.errors?.length ? ` · ${res.errors.length} aviso(s)` : ''}`,
      )
      await reload()
    } catch (e: any) {
      setSyncMsg(getErrorMessage(e))
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageTitle
        title="Catálogo e estoque"
        subtitle={`${items.length} peças${lowCount ? ` · ${lowCount} em falta ou baixo` : ''}${
          syncedAt ? ` · Tiny em ${fmtDate(syncedAt)}` : ''
        }`}
        action={{ label: 'Nova peça', onClick: openNew }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar peça, SKU ou cor…"
          className="max-w-xs"
        />
        <div className="w-44">
          <NativeSelect
            value={segment}
            onChange={setSegment}
            options={PRODUCT_SEGMENTS}
            placeholder="Todos os segmentos"
          />
        </div>
        <div className="w-44">
          <NativeSelect
            value={stockFilter}
            onChange={setStockFilter}
            options={[
              { value: 'baixo', label: 'Estoque baixo' },
              { value: 'esgotado', label: 'Esgotado' },
            ]}
            placeholder="Todo o estoque"
          />
        </div>
        {isAdmin ? (
          <Button
            variant="outline"
            size="sm"
            onClick={syncTiny}
            disabled={syncing}
            className="ml-auto"
          >
            <DownloadCloud className="h-4 w-4" />
            {syncing ? 'Sincronizando…' : 'Sincronizar Tiny'}
          </Button>
        ) : null}
      </div>

      {syncMsg ? <p className="text-xs text-muted-foreground">{syncMsg}</p> : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : visible.length === 0 ? (
        <Empty>
          {items.length === 0
            ? 'Nenhuma peça no catálogo. Cadastre as peças ou sincronize com o Tiny.'
            : 'Nenhuma peça encontrada.'}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          {visible.map((p) => {
            const st = stockStatus(p)
            return (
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
                    <Pill
                      label={`${st.label}${st.value !== null ? ` · ${st.value}` : ''}`}
                      className={st.chip}
                    />
                    {p.active === false ? (
                      <Pill label="Inativo" className="bg-rose-50 text-rose-700" />
                    ) : null}
                    {(p as any).no_app ? (
                      <Pill label="No app" className="bg-emerald-100 text-emerald-700" />
                    ) : (
                      <Pill label="Fora do app" className="bg-slate-100 text-slate-500" />
                    )}
                    {p.tiny_id ? (
                      <span className="text-[10px] uppercase tracking-wide text-slate-400">
                        Tiny {p.tiny_id}
                      </span>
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
            )
          })}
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
            <Field label="Estoque atual">
              <Input
                type="number"
                min={0}
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: e.target.value })}
                placeholder="0"
              />
            </Field>
            <Field label="Estoque mínimo" hint="Abaixo disso a peça entra em alerta.">
              <Input
                type="number"
                min={0}
                value={form.stock_min}
                onChange={(e) => setForm({ ...form, stock_min: e.target.value })}
                placeholder="0"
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
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
                className="h-4 w-4"
              />
              Peça ativa no catálogo
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
              <input
                type="checkbox"
                checked={form.no_app}
                onChange={(e) => setForm({ ...form, no_app: e.target.checked })}
                className="h-4 w-4"
              />
              <span>
                <strong>Publicar no app</strong> — aparece para o cliente na loja do celular
              </span>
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
