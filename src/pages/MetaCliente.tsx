import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Target,
  TrendingUp,
  UserCheck,
  UserX,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Mes = {
  mes: string
  total: number
  com_cliente: number
  sem_cliente: number
  pct_identificado: number
  valor_com: number
  valor_sem: number
}
type Venda = {
  numero: string
  data: string
  valor: number
  vendedor: string
  contato: string
  motivo: string
}
type Dados = {
  meta: string
  prioridade_definida_em: string
  hoje: {
    pedidos: number
    com_cliente: number
    sem_cliente: number
    pct_identificado: number
    falta_para_meta_pct: number
    valor_com_cliente: number
    valor_sem_cliente: number
    pct_valor_fora_base: number
  }
  por_mes: Mes[]
  vendas_sem_cliente: Venda[]
  observacao: string
}

function brl(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

const NOME_MES: Record<string, string> = {
  '01': 'Jan',
  '02': 'Fev',
  '03': 'Mar',
  '04': 'Abr',
  '05': 'Mai',
  '06': 'Jun',
  '07': 'Jul',
  '08': 'Ago',
  '09': 'Set',
  '10': 'Out',
  '11': 'Nov',
  '12': 'Dez',
}

export default function MetaCliente() {
  const { isAdmin } = useAuth()
  const [d, setD] = useState<Dados | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const r = (await pb.send('/backend/v1/crm/meta-cliente', { method: 'GET' })) as Dados
      setD(r)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (isAdmin) carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  if (!isAdmin) {
    return (
      <div className="max-w-3xl">
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores acompanham a meta.
        </div>
      </div>
    )
  }

  const h = d?.hoje
  const meses = d?.por_mes || []
  const maxMes = meses.length ? Math.max(...meses.map((m) => m.total)) : 1
  const vendas = (d?.vendas_sem_cliente || []).filter((v) => {
    const q = busca.trim().toLowerCase()
    if (!q) return true
    return v.numero.includes(q) || v.vendedor.toLowerCase().includes(q) || v.data.includes(q)
  })

  // ultimo mes completo com dado (para mostrar tendencia real)
  const ultimo = meses.length ? meses[meses.length - 1] : null

  return (
    <div className="max-w-5xl space-y-5">
      <PageTitle
        title="Meta: toda venda com cliente cadastrado"
        subtitle="Cada venda sem cliente é um consumidor que não entra em campanha, agenda nem cashback"
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {carregando ? <p className="text-sm text-muted-foreground">Calculando…</p> : null}
      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}

      {h ? (
        <>
          {/* barra da meta */}
          <div className="rounded-xl border bg-white p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <Target className="h-4 w-4" />
                  Progresso da meta
                </p>
                <p className="mt-1 text-3xl font-semibold">
                  {h.pct_identificado}%
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    das vendas com cliente identificado
                  </span>
                </p>
              </div>
              <div className="text-right text-sm">
                <p className="text-muted-foreground">
                  {h.com_cliente} de {h.pedidos} pedidos
                </p>
                <p className="text-muted-foreground">
                  faltam {h.falta_para_meta_pct} p.p. para 100%
                </p>
              </div>
            </div>
            <div className="mt-3 h-4 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all ${
                  h.pct_identificado >= 90
                    ? 'bg-emerald-500'
                    : h.pct_identificado >= 60
                      ? 'bg-amber-500'
                      : 'bg-rose-500'
                }`}
                style={{ width: `${Math.max(2, h.pct_identificado)}%` }}
              />
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-emerald-50 p-3">
                <p className="flex items-center gap-1 text-xs text-emerald-700">
                  <UserCheck className="h-3 w-3" /> Com cliente
                </p>
                <p className="text-lg font-semibold text-emerald-800">{h.com_cliente}</p>
                <p className="text-xs text-emerald-700">{brl(h.valor_com_cliente)}</p>
              </div>
              <div className="rounded-lg bg-rose-50 p-3">
                <p className="flex items-center gap-1 text-xs text-rose-700">
                  <UserX className="h-3 w-3" /> Sem cliente
                </p>
                <p className="text-lg font-semibold text-rose-800">{h.sem_cliente}</p>
                <p className="text-xs text-rose-700">{brl(h.valor_sem_cliente)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-600">Faturamento fora da base</p>
                <p className="text-lg font-semibold text-slate-800">{h.pct_valor_fora_base}%</p>
                <p className="text-xs text-slate-500">não gera relacionamento</p>
              </div>
            </div>
          </div>

          {/* evolução por mês */}
          <div className="rounded-xl border bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-semibold">
                <TrendingUp className="h-4 w-4" />
                Evolução mês a mês
              </h2>
              {ultimo ? (
                <Pill
                  label={`${NOME_MES[ultimo.mes.slice(5)] || ultimo.mes} está em ${ultimo.pct_identificado}%`}
                  className={
                    ultimo.pct_identificado >= 80
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-amber-100 text-amber-800'
                  }
                />
              ) : null}
            </div>
            <div className="mt-4 space-y-2">
              {meses.map((m) => (
                <div key={m.mes} className="flex items-center gap-2 text-xs">
                  <span className="w-10 shrink-0 text-muted-foreground">
                    {NOME_MES[m.mes.slice(5)] || m.mes}
                  </span>
                  <div className="flex h-5 flex-1 overflow-hidden rounded bg-slate-100">
                    <div
                      className="h-full bg-emerald-500"
                      style={{ width: `${(m.com_cliente / maxMes) * 100}%` }}
                      title={`${m.com_cliente} com cliente`}
                    />
                    <div
                      className="h-full bg-rose-400"
                      style={{ width: `${(m.sem_cliente / maxMes) * 100}%` }}
                      title={`${m.sem_cliente} sem cliente`}
                    />
                  </div>
                  <span className="w-14 shrink-0 text-right font-medium">
                    {m.pct_identificado}%
                  </span>
                  <span className="w-24 shrink-0 text-right text-muted-foreground">
                    {brl(m.valor_sem)}
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Verde = com cliente cadastrado · Vermelho = sem cliente · Valor à direita =
              faturamento fora da base
            </p>
          </div>

          {/* vendas a corrigir */}
          <div className="rounded-xl border bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <h2 className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Vendas para corrigir no Tiny
              </h2>
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar pedido, vendedor ou data"
                className="w-56 rounded-md border px-3 py-1.5 text-sm"
              />
            </div>
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Pedido</th>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2 text-right">Valor</th>
                    <th className="px-3 py-2">Vendedor</th>
                    <th className="px-3 py-2">Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {vendas.map((v, i) => (
                    <tr key={i} className="border-t">
                      <td className="px-3 py-1.5 font-medium">#{v.numero}</td>
                      <td className="px-3 py-1.5 text-slate-600">{v.data}</td>
                      <td className="px-3 py-1.5 text-right">{brl(v.valor)}</td>
                      <td className="px-3 py-1.5 text-slate-600">{v.vendedor}</td>
                      <td className="px-3 py-1.5 text-xs text-slate-500">{v.motivo}</td>
                    </tr>
                  ))}
                  {!vendas.length ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                        Nenhuma venda sem cliente. Meta atingida no período.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            {d && d.vendas_sem_cliente.length >= 200 ? (
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                Mostrando as 200 mais recentes de {h.sem_cliente}.
              </p>
            ) : null}
          </div>

          {/* como fazer */}
          <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
            <p className="mb-2 flex items-center gap-2 font-medium text-slate-700">
              <CheckCircle2 className="h-4 w-4" />
              O que fazer para bater a meta
            </p>
            <ul className="list-disc space-y-1 pl-4">
              <li>
                <strong>No Tiny:</strong> abra o pedido pelo número (coluna Pedido), troque o
                contato de “Consumidor Final” pelo cliente real e salve.
              </li>
              <li>
                <strong>No balcão:</strong> peça nome e WhatsApp <em>antes</em> de fechar a venda —
                CPF só se o cliente quiser nota no nome dele.
              </li>
              <li>
                <strong>Regra de ouro:</strong> venda sem cadastro é venda que não volta. Você perde
                a recompra, a campanha e o cashback daquele cliente.
              </li>
              <li>
                <strong>Depois de corrigir:</strong> me avise que eu rodo a sincronização e este
                número sobe sozinho.
              </li>
            </ul>
          </div>

          <Button variant="outline" size="sm" onClick={carregar} disabled={carregando}>
            <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </>
      ) : null}
    </div>
  )
}
