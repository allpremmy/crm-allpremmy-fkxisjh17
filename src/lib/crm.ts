/* Tipos, constantes e helpers do CRM AllPremmy */

export type Contact = {
  id: string
  name: string
  phone?: string
  recompra_step?: number
  recompra_next_at?: string
  recompra_paused?: boolean
  email?: string
  doc?: string
  company?: string
  kind?: string
  source?: string
  city?: string
  state?: string
  notes?: string
  owner?: string
  segment?: string
  last_purchase_at?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  whatsapp_labels?: string
  wa_last_in_at?: string
  wa_unread?: number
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
  segment?: string
  reorder_days?: number
  stock?: number
  stock_min?: number
  tiny_id?: string
  tiny_synced_at?: string
  variation?: string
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
  segment?: string
  score?: number
  score_fit?: number
  score_intent?: number
  first_contact_at?: string
  next_action_at?: string
  touch_count?: number
  cadence_step?: number
  cadence_next_at?: string
  cadence_paused?: boolean
  created: string
  updated: string
  expand?: { contact?: Contact }
}

export const LOSS_REASONS = [
  { value: 'preco', label: 'Preço' },
  { value: 'estoque', label: 'Estoque / tamanho' },
  { value: 'prazo', label: 'Prazo de entrega' },
  { value: 'silencio', label: 'Cliente sumiu' },
  { value: 'concorrente', label: 'Comprou no concorrente' },
  { value: 'desistiu', label: 'Desistiu da compra' },
  { value: 'outro', label: 'Outro' },
]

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
  expand?: { contact?: Contact; deal?: Deal }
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

// Funil no padrão Kommo: 7 etapas, cada uma com critério de saída e SLA (em horas)
export const STAGES = [
  {
    value: 'novo',
    label: 'Novo lead',
    chip: 'bg-slate-100 text-slate-700',
    exit: 'Primeiro contato feito',
    sla: 1,
    slaText: '5 min WhatsApp · 1 h site',
  },
  {
    value: 'contato',
    label: 'Contato feito',
    chip: 'bg-sky-100 text-sky-700',
    exit: 'Dados mínimos preenchidos',
    sla: 24,
    slaText: '24 h',
  },
  {
    value: 'qualificado',
    label: 'Qualificado',
    chip: 'bg-cyan-100 text-cyan-800',
    exit: 'Proposta ou amostra enviada',
    sla: 48,
    slaText: '48 h',
  },
  {
    value: 'proposta',
    label: 'Proposta enviada',
    chip: 'bg-indigo-100 text-indigo-700',
    exit: 'Objeção mapeada',
    sla: 72,
    slaText: '3 dias',
  },
  {
    value: 'negociacao',
    label: 'Negociação',
    chip: 'bg-amber-100 text-amber-800',
    exit: 'Decisão registrada',
    sla: 168,
    slaText: '7 dias',
  },
  {
    value: 'ganho',
    label: 'Ganho',
    chip: 'bg-emerald-100 text-emerald-700',
    exit: 'Venda fechada com valor e canal',
    sla: 0,
    slaText: '—',
  },
  {
    value: 'perdido',
    label: 'Perdido',
    chip: 'bg-rose-100 text-rose-700',
    exit: 'Motivo obrigatório',
    sla: 0,
    slaText: '—',
  },
]

export const OPEN_STAGES = ['novo', 'contato', 'qualificado', 'proposta', 'negociacao']

export const SEGMENTS = [
  { value: 'vestuario', label: 'Vestuário' },
  { value: 'perfumaria', label: 'Perfumaria' },
  { value: 'ambos', label: 'Vestuário + Perfumaria' },
]

export const PRODUCT_SEGMENTS = [
  { value: 'vestuario', label: 'Vestuário' },
  { value: 'perfumaria', label: 'Perfumaria' },
]

// Score Kommo: Fit (0-50) + Intenção (0-50)
export const SCORE_BANDS = [
  {
    min: 70,
    label: 'Quente',
    chip: 'bg-rose-100 text-rose-700',
    action: 'Contato humano em até 1 h',
  },
  { min: 31, label: 'Morno', chip: 'bg-amber-100 text-amber-800', action: 'Follow-up ativo' },
  { min: 0, label: 'Frio', chip: 'bg-slate-100 text-slate-600', action: 'Nutrir' },
]

export function scoreBand(score?: number | null) {
  const s = typeof score === 'number' ? score : 0
  return SCORE_BANDS.find((b) => s >= b.min) ?? SCORE_BANDS[2]
}

/** Horas paradas na etapa atual, a partir do último update. */
export function hoursInStage(deal: { updated?: string; created?: string }): number {
  const ref = deal.updated || deal.created
  if (!ref) return 0
  const d = new Date(ref.replace(' ', 'T'))
  return Math.max(0, Math.round((Date.now() - d.getTime()) / 36e5))
}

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

// Rótulo de relacionamento da base (Onda 1, 14/11/2026).
// "sem_nome" = falou com a loja no WhatsApp e nunca informou o nome
// (o dono pediu: são contatos importantes, entram na recuperação).
// "sistema" = registro genérico do ERP, tipo "Consumidor Final": não é pessoa.
export const CONTACT_TIPO = [
  { value: 'cliente', label: 'Cliente', chip: 'bg-emerald-100 text-emerald-700' },
  { value: 'fornecedor', label: 'Fornecedor', chip: 'bg-slate-100 text-slate-600' },
  { value: 'sem_nome', label: 'Sem nome', chip: 'bg-amber-100 text-amber-800' },
  { value: 'indefinido', label: 'Indefinido', chip: 'bg-sky-100 text-sky-700' },
  { value: 'sistema', label: 'Balcão / sistema', chip: 'bg-slate-100 text-slate-400' },
]

export const RFM_SEGMENTS = [
  { value: 'campeao', label: 'Campeão', chip: 'bg-emerald-100 text-emerald-700' },
  { value: 'fiel', label: 'Fiel', chip: 'bg-emerald-50 text-emerald-700' },
  { value: 'potencial', label: 'Potencial', chip: 'bg-sky-100 text-sky-700' },
  { value: 'novo', label: 'Novo', chip: 'bg-indigo-100 text-indigo-700' },
  { value: 'em_risco', label: 'Em risco', chip: 'bg-amber-100 text-amber-800' },
  { value: 'hibernando', label: 'Hibernando', chip: 'bg-orange-100 text-orange-800' },
  { value: 'perdido', label: 'Perdido', chip: 'bg-rose-100 text-rose-700' },
  { value: 'sem_compra', label: 'Sem compra', chip: 'bg-slate-100 text-slate-600' },
]

export const ACTIVITY_KIND = [
  { value: 'ligacao', label: 'Ligação' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'E-mail' },
  { value: 'visita', label: 'Visita' },
  { value: 'reuniao', label: 'Reunião' },
  { value: 'tarefa', label: 'Tarefa' },
  { value: 'recompra', label: 'Recompra' },
  { value: 'reativacao', label: 'Reativação' },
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
  { value: 'perfume', label: 'Perfume' },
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
  const d = new Date(value.length <= 10 ? `${value}T00:00:00` : value.replace(' ', 'T'))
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

/** "2026-11" → "novembro de 2026" */
export function monthlyGoalLabel(period?: string | null): string {
  if (!period) return '—'
  const [y, m] = period.split('-')
  if (!y || !m) return period
  return new Date(Number(y), Number(m) - 1, 1)
    .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    .replace(/^./, (c) => c.toUpperCase())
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

/** Situação de estoque de uma peça, a partir de stock/stock_min. */
export function stockStatus(p: { stock?: number; stock_min?: number }) {
  const s = typeof p.stock === 'number' ? p.stock : null
  if (s === null) return { label: 'Sem estoque', chip: 'bg-slate-100 text-slate-600', value: null }
  const min = p.stock_min || 0
  if (s <= 0) return { label: 'Esgotado', chip: 'bg-rose-100 text-rose-700', value: s }
  if (min && s <= min) return { label: 'Baixo', chip: 'bg-amber-100 text-amber-800', value: s }
  return { label: 'Disponível', chip: 'bg-emerald-100 text-emerald-700', value: s }
}
