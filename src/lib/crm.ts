/* Tipos, constantes e helpers do CRM AllPremmy */

export type Contact = {
  id: string
  name: string
  phone?: string
  email?: string
  doc?: string
  company?: string
  kind?: string
  source?: string
  city?: string
  state?: string
  notes?: string
  owner?: string
  created: string
  updated: string
}

export type Product = {
  id: string
  name: string
  sku?: string
  category?: string
  sizes?: string[]
  colors?: string
  price?: number
  cost?: number
  active?: boolean
  notes?: string
}

export type Deal = {
  id: string
  title: string
  contact: string
  stage?: string
  value?: number
  channel?: string
  expected_close?: string
  loss_reason?: string
  notes?: string
  owner?: string
  created: string
  expand?: { contact?: Contact }
}

export type Activity = {
  id: string
  title: string
  kind?: string
  contact?: string
  deal?: string
  due?: string
  done?: boolean
  notes?: string
  owner?: string
  expand?: { contact?: Contact }
}

export type Order = {
  id: string
  code?: string
  contact: string
  deal?: string
  status?: string
  channel?: string
  total?: number
  discount?: number
  placed_at?: string
  delivery_at?: string
  notes?: string
  owner?: string
  created: string
  expand?: { contact?: Contact }
}

export type OrderItem = {
  id: string
  order: string
  product?: string
  description?: string
  size?: string
  color?: string
  qty: number
  unit_price?: number
  expand?: { product?: Product }
}

export type AfterSale = {
  id: string
  order: string
  contact?: string
  kind?: string
  status?: string
  reason?: string
  resolution?: string
  opened_at?: string
  resolved_at?: string
  owner?: string
  created: string
  expand?: { order?: Order; contact?: Contact }
}

export type Goal = {
  id: string
  period: string
  owner?: string
  target_amount?: number
  commission_pct?: number
  notes?: string
}

export const STAGES = [
  { value: 'novo', label: 'Novo lead', chip: 'bg-slate-100 text-slate-700' },
  { value: 'contato', label: 'Contato feito', chip: 'bg-sky-100 text-sky-700' },
  { value: 'proposta', label: 'Proposta', chip: 'bg-indigo-100 text-indigo-700' },
  { value: 'negociacao', label: 'Negociação', chip: 'bg-amber-100 text-amber-800' },
  { value: 'ganho', label: 'Ganho', chip: 'bg-emerald-100 text-emerald-700' },
  { value: 'perdido', label: 'Perdido', chip: 'bg-rose-100 text-rose-700' },
]

export const OPEN_STAGES = ['novo', 'contato', 'proposta', 'negociacao']

export const CHANNELS = [
  { value: 'loja', label: 'Loja física' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'site', label: 'Loja online' },
  { value: 'atacado', label: 'Atacado' },
  { value: 'indicacao', label: 'Indicação' },
  { value: 'outro', label: 'Outro' },
]

export const ORDER_STATUS = [
  { value: 'rascunho', label: 'Rascunho', chip: 'bg-slate-100 text-slate-700' },
  { value: 'confirmado', label: 'Confirmado', chip: 'bg-sky-100 text-sky-700' },
  { value: 'producao', label: 'Em produção', chip: 'bg-amber-100 text-amber-800' },
  { value: 'enviado', label: 'Enviado', chip: 'bg-indigo-100 text-indigo-700' },
  { value: 'entregue', label: 'Entregue', chip: 'bg-emerald-100 text-emerald-700' },
  { value: 'cancelado', label: 'Cancelado', chip: 'bg-rose-100 text-rose-700' },
]

export const CONTACT_KIND = [
  { value: 'pessoa_fisica', label: 'Consumidor final' },
  { value: 'loja_revenda', label: 'Loja / revenda' },
]

export const ACTIVITY_KIND = [
  { value: 'ligacao', label: 'Ligação' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'E-mail' },
  { value: 'visita', label: 'Visita' },
  { value: 'reuniao', label: 'Reunião' },
  { value: 'tarefa', label: 'Tarefa' },
]

export const AFTER_KIND = [
  { value: 'troca', label: 'Troca' },
  { value: 'devolucao', label: 'Devolução' },
  { value: 'defeito', label: 'Defeito' },
  { value: 'ajuste', label: 'Ajuste' },
]

export const AFTER_STATUS = [
  { value: 'aberto', label: 'Aberto', chip: 'bg-amber-100 text-amber-800' },
  { value: 'em_analise', label: 'Em análise', chip: 'bg-sky-100 text-sky-700' },
  { value: 'resolvido', label: 'Resolvido', chip: 'bg-emerald-100 text-emerald-700' },
  { value: 'recusado', label: 'Recusado', chip: 'bg-rose-100 text-rose-700' },
]

export const CATEGORIES = [
  { value: 'camisa', label: 'Camisa' },
  { value: 'camiseta', label: 'Camiseta' },
  { value: 'calca', label: 'Calça' },
  { value: 'bermuda', label: 'Bermuda' },
  { value: 'terno', label: 'Terno' },
  { value: 'jaqueta', label: 'Jaqueta' },
  { value: 'acessorio', label: 'Acessório' },
  { value: 'outro', label: 'Outro' },
]

export const SIZES = ['PP', 'P', 'M', 'G', 'GG', 'XGG']

export function labelOf(list: { value: string; label: string }[], value?: string | null): string {
  return list.find((i) => i.value === value)?.label ?? '—'
}

export function chipOf(
  list: { value: string; label: string; chip?: string }[],
  value?: string | null,
): string {
  return list.find((i) => i.value === value)?.chip ?? 'bg-slate-100 text-slate-700'
}

export function brl(value?: number | null): string {
  const n = typeof value === 'number' ? value : 0
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function fmtDate(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value.replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('pt-BR')
}

export function todayInput(): string {
  const d = new Date()
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function monthInput(date = new Date()): string {
  const m = `${date.getMonth() + 1}`.padStart(2, '0')
  return `${date.getFullYear()}-${m}`
}

export function isThisMonth(value?: string | null): boolean {
  if (!value) return false
  const d = new Date(value.replace(' ', 'T'))
  const now = new Date()
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
}

export function isToday(value?: string | null): boolean {
  if (!value) return false
  const d = new Date(value.replace(' ', 'T'))
  const now = new Date()
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  )
}

export function isOverdue(value?: string | null): boolean {
  if (!value) return false
  const d = new Date(value.replace(' ', 'T'))
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return d.getTime() < start.getTime()
}

export function digits(value?: string | null): string {
  return (value ?? '').replace(/\D/g, '')
}

export function whatsappLink(phone?: string | null): string | null {
  const d = digits(phone)
  if (d.length < 10) return null
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}`
}
