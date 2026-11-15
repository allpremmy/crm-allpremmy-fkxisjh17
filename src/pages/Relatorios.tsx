import { useEffect, useState } from 'react'
import {
  BarChart3,
  Download,
  Package,
  RefreshCw,
  Repeat,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Aba = 'mix' | 'vende_encalha' | 'conversao' | 'recompra'

function brl(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

const ABAS: { id: Aba; label: string }[] = [
  { id: 'mix', label: 'Mix e curva ABC' },
  { id: 'vende_encalha', label: 'Vende / encalha' },
  { id: 'conversao', label: 'Conversão' },
  { id: 'recompra', label: 'Recompra' },
]

export default function Relatorios() {
  const { isAdmin } = useAuth()
  const [aba, setAba] = useState<Aba>('mix')
  const [dados, setDados] = useState<any>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [dias, setDias] = useState('365')
  const [busca, setBusca] = useState('')

  async function carregar(t: Aba = aba) {
    setCarregando(true)
    setErro('')
    setDados(null)
    try {
      const r = await pb.send(`/backend/v1/crm/relatorio?tipo=${t}&dias=${dias}`, { method: 'GET' })
      setDados(r)
      setBusca('')
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (isAdmin) carregar(aba)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, aba, dias])

  function baixarCsv() {
    if (!dados?.csv) return
    const blob = new Blob(['\ufeff' + dados.csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = dados.csv_nome || 'relatorio.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!isAdmin) {
    return (
      <div className="max-w-3xl">
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores acessam os relatórios.
        </div>
      </div>
    )
  }

  const filtra = (lista: any[], campos: string[]) => {
    const q = busca.trim().toLowerCase()
    if (!q) return lista
    return lista.filter((i) =>
      campos.some((c) =>
        String(i[c] || '')
          .toLowerCase()
          .includes(q),
      ),
    )
  }

  return (
    <div className="max-w-6xl space-y-5">
      <PageTitle
        title="Relatórios"
        subtitle="Mix, giro, conversão e recompra — todo relatório exporta CSV"
        action={{ label: 'Atualizar', onClick: () => carregar() }}
      />

      <div className="flex flex-wrap items-center gap-2">
        {ABAS.map((a) => (
          <button
            key={a.id}
            onClick={() => setAba(a.id)}
            className={`rounded-lg px-3 py-2 text-sm font-medium ${
              aba === a.id
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            {a.label}
          </button>
        ))}
        <select
          value={dias}
          onChange={(e) => setDias(e.target.value)}
          className="ml-auto rounded-md border bg-white px-3 py-2 text-sm"
        >
          <option value="30">Últimos 30 dias</option>
          <option value="90">Últimos 90 dias</option>
          <option value="180">Últimos 180 dias</option>
          <option value="365">Últimos 12 meses</option>
        </select>
        <Button variant="outline" size="sm" onClick={() => carregar()} disabled={carregando}>
          <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
          Recalcular
        </Button>
        <Button size="sm" onClick={baixarCsv} disabled={!dados?.csv}>
          <Download className="h-4 w-4" />
          Baixar CSV
        </Button>
      </div>

      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}
      {carregando ? <p className="text-sm text-muted-foreground">Calculando…</p> : null}

      {/* ---------- MIX ---------- */}
      {aba === 'mix' && dados ? (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Receita no período
              </p>
              <p className="text-lg font-semibold">{brl(dados.receita_total)}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Produtos vendidos
              </p>
              <p className="text-lg font-semibold">{dados.produtos_vendidos}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Curva A (80% receita)
              </p>
              <p className="text-lg font-semibold text-emerald-600">{dados.resumo_abc?.A || 0}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Curva C (cauda)
              </p>
              <p className="text-lg font-semibold text-slate-500">{dados.resumo_abc?.C || 0}</p>
            </div>
          </div>

          <div className="rounded-xl border bg-white p-5">
            <h2 className="flex items-center gap-2 font-semibold">
              <BarChart3 className="h-4 w-4" />
              Por categoria
            </h2>
            <div className="mt-3 space-y-2">
              {(dados.por_categoria || []).map((c: any) => (
                <div key={c.categoria} className="flex items-center gap-3 text-sm">
                  <span className="w-24 shrink-0 capitalize text-slate-600">{c.categoria}</span>
                  <div className="h-4 flex-1 overflow-hidden rounded bg-slate-100">
                    <div
                      className="h-full rounded bg-slate-800"
                      style={{ width: `${Math.max(2, c.pct_receita)}%` }}
                    />
                  </div>
                  <span className="w-24 shrink-0 text-right font-medium">{brl(c.receita)}</span>
                  <span className="w-12 shrink-0 text-right text-xs text-muted-foreground">
                    {c.pct_receita}%
                  </span>
                  <span className="w-16 shrink-0 text-right text-xs text-muted-foreground">
                    {c.margem_pct !== null ? `${c.margem_pct}% mg` : '—'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <h2 className="flex items-center gap-2 font-semibold">
                <Package className="h-4 w-4" />
                Por produto
              </h2>
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar produto ou SKU"
                className="w-56 rounded-md border px-3 py-1.5 text-sm"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">ABC</th>
                    <th className="px-3 py-2">Produto</th>
                    <th className="px-3 py-2">Categoria</th>
                    <th className="px-3 py-2 text-right">Qtd</th>
                    <th className="px-3 py-2 text-right">Receita</th>
                    <th className="px-3 py-2 text-right">Margem</th>
                    <th className="px-3 py-2 text-right">Estoque</th>
                  </tr>
                </thead>
                <tbody>
                  {filtra(dados.por_produto || [], ['produto', 'sku']).map((p: any, i: number) => (
                    <tr key={i} className="border-t">
                      <td className="px-3 py-1.5">
                        <Pill
                          label={p.curva_abc}
                          className={
                            p.curva_abc === 'A'
                              ? 'bg-emerald-100 text-emerald-700'
                              : p.curva_abc === 'B'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                          }
                        />
                      </td>
                      <td className="max-w-[280px] truncate px-3 py-1.5">{p.produto}</td>
                      <td className="px-3 py-1.5 capitalize text-slate-600">{p.categoria}</td>
                      <td className="px-3 py-1.5 text-right">{p.qtd}</td>
                      <td className="px-3 py-1.5 text-right font-medium">{brl(p.receita)}</td>
                      <td className="px-3 py-1.5 text-right">
                        {p.margem_pct !== null ? `${p.margem_pct}%` : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right text-slate-500">{p.estoque_atual}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}

      {/* ---------- VENDE / ENCALHA ---------- */}
      {aba === 'vende_encalha' && dados ? (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
              <p className="text-xs uppercase tracking-wide text-rose-700">Encalhado</p>
              <p className="text-lg font-semibold text-rose-800">{dados.resumo?.encalhado || 0}</p>
              <p className="text-xs text-rose-700">{brl(dados.valor_parado_custo)} a custo</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Vendendo</p>
              <p className="text-lg font-semibold text-emerald-600">{dados.resumo?.vende || 0}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Vendeu e zerou
              </p>
              <p className="text-lg font-semibold">{dados.resumo?.vendeu_zerou || 0}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Sem estoque nem venda
              </p>
              <p className="text-lg font-semibold text-slate-500">
                {dados.resumo?.sem_estoque_sem_venda || 0}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="flex items-center gap-2 font-medium">
              <TrendingDown className="h-4 w-4" />
              {brl(dados.valor_parado_custo)} parados em estoque que nunca vendeu
            </p>
            <p className="mt-1 text-amber-800">
              A preço de venda são {brl(dados.valor_parado_venda)}. Ordenados pelo maior valor
              parado — o topo da lista é onde está mais dinheiro dormindo.
            </p>
          </div>

          <div className="rounded-xl border bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <h2 className="font-semibold">Produtos</h2>
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar produto ou SKU"
                className="w-56 rounded-md border px-3 py-1.5 text-sm"
              />
            </div>
            <div className="max-h-[520px] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Classe</th>
                    <th className="px-3 py-2">Produto</th>
                    <th className="px-3 py-2 text-right">Vendido</th>
                    <th className="px-3 py-2 text-right">Estoque</th>
                    <th className="px-3 py-2 text-right">Valor parado</th>
                    <th className="px-3 py-2">App</th>
                  </tr>
                </thead>
                <tbody>
                  {filtra(dados.itens || [], ['produto', 'sku'])
                    .slice(0, 300)
                    .map((p: any, i: number) => (
                      <tr key={i} className="border-t">
                        <td className="px-3 py-1.5">
                          <Pill
                            label={p.classe.replace(/_/g, ' ')}
                            className={
                              p.classe === 'encalhado'
                                ? 'bg-rose-100 text-rose-700'
                                : p.classe === 'vende'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-slate-100 text-slate-600'
                            }
                          />
                        </td>
                        <td className="max-w-[300px] truncate px-3 py-1.5">{p.produto}</td>
                        <td className="px-3 py-1.5 text-right">{p.qtd_vendida}</td>
                        <td className="px-3 py-1.5 text-right">{p.estoque}</td>
                        <td className="px-3 py-1.5 text-right font-medium">
                          {p.valor_estoque > 0 ? brl(p.valor_estoque) : '—'}
                        </td>
                        <td className="px-3 py-1.5 text-center">
                          {p.no_app ? <span className="text-emerald-600">✓</span> : '—'}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <p className="border-t px-4 py-2 text-xs text-muted-foreground">
              Mostrando até 300 linhas. O CSV traz todas as {(dados.itens || []).length}.
            </p>
          </div>
        </>
      ) : null}

      {/* ---------- CONVERSAO ---------- */}
      {aba === 'conversao' && dados ? (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Pedidos válidos
              </p>
              <p className="text-lg font-semibold">{dados.totais?.pedidos_validos}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Receita</p>
              <p className="text-lg font-semibold">{brl(dados.totais?.receita)}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Ticket médio</p>
              <p className="text-lg font-semibold">{brl(dados.totais?.ticket_medio)}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-xs uppercase tracking-wide text-amber-700">Cancelamento</p>
              <p className="text-lg font-semibold text-amber-800">
                {dados.totais?.taxa_cancelamento_pct}%
              </p>
              <p className="text-xs text-amber-700">{brl(dados.totais?.receita_cancelada)}</p>
            </div>
          </div>

          <div className="rounded-xl border bg-white p-5">
            <h2 className="flex items-center gap-2 font-semibold">
              <TrendingUp className="h-4 w-4" />
              Por vendedor
            </h2>
            <div className="mt-3 space-y-2">
              {(dados.por_vendedor || []).map((v: any) => (
                <div key={v.vendedor} className="rounded-lg border px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium">
                      {v.vendedor === 'sem_vendedor' ? 'Sem vendedor' : v.vendedor}
                    </span>
                    <span className="text-muted-foreground">
                      {v.pedidos} pedidos · {brl(v.valor)} · ticket {brl(v.ticket_medio)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${v.pct_entregue >= 95 ? 'bg-emerald-500' : v.pct_entregue >= 80 ? 'bg-amber-500' : 'bg-rose-500'}`}
                        style={{ width: `${v.pct_entregue}%` }}
                      />
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {v.pct_entregue}% entregue
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border bg-white p-5">
              <h2 className="font-semibold">Por status</h2>
              <div className="mt-2 space-y-1 text-sm">
                {Object.entries(dados.por_status || {})
                  .sort((a: any, b: any) => b[1].qtd - a[1].qtd)
                  .map(([st, v]: any) => (
                    <div key={st} className="flex justify-between">
                      <span className="capitalize text-slate-600">{st}</span>
                      <span className="font-medium">
                        {v.qtd} · {brl(v.valor)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
            <div className="rounded-xl border bg-white p-5">
              <h2 className="font-semibold">Por segmento</h2>
              <div className="mt-2 space-y-1 text-sm">
                {Object.entries(dados.por_segmento || {}).map(([sg, v]: any) => (
                  <div key={sg} className="flex justify-between">
                    <span className="capitalize text-slate-600">{sg}</span>
                    <span className="font-medium">
                      {v.qtd} · {brl(v.valor)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* ---------- RECOMPRA ---------- */}
      {aba === 'recompra' && dados ? (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Clientes com compra
              </p>
              <p className="text-lg font-semibold">{dados.resumo?.clientes_com_compra}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-xs uppercase tracking-wide text-amber-700">Taxa de recompra</p>
              <p className="text-lg font-semibold text-amber-800">
                {dados.resumo?.taxa_recompra_pct}%
              </p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Compraram 1×</p>
              <p className="text-lg font-semibold">{dados.resumo?.compraram_uma_vez}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Gasto médio</p>
              <p className="text-lg font-semibold">{brl(dados.resumo?.gasto_medio_cliente)}</p>
            </div>
          </div>

          {dados.resumo?.taxa_recompra_pct < 20 ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <p className="flex items-center gap-2 font-medium">
                <Repeat className="h-4 w-4" />
                Recompra de {dados.resumo?.taxa_recompra_pct}% — o problema central do negócio
              </p>
              <p className="mt-1">
                {dados.resumo?.compraram_uma_vez} de {dados.resumo?.clientes_com_compra} clientes
                compraram uma vez e nunca voltaram. É sobre isso que a agenda, as campanhas e o
                cashback trabalham.
              </p>
            </div>
          ) : null}

          <div className="rounded-xl border bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <h2 className="font-semibold">Clientes por número de compras</h2>
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar cliente"
                className="w-56 rounded-md border px-3 py-1.5 text-sm"
              />
            </div>
            <div className="max-h-[520px] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Cliente</th>
                    <th className="px-3 py-2 text-right">Compras</th>
                    <th className="px-3 py-2 text-right">Total gasto</th>
                    <th className="px-3 py-2 text-right">Ticket</th>
                    <th className="px-3 py-2">Última</th>
                    <th className="px-3 py-2 text-right">Dias sem</th>
                  </tr>
                </thead>
                <tbody>
                  {filtra(dados.clientes || [], ['cliente']).map((c: any, i: number) => (
                    <tr key={i} className="border-t">
                      <td className="max-w-[240px] truncate px-3 py-1.5">{c.cliente}</td>
                      <td className="px-3 py-1.5 text-right font-medium">{c.pedidos}</td>
                      <td className="px-3 py-1.5 text-right">{brl(c.total_gasto)}</td>
                      <td className="px-3 py-1.5 text-right">{brl(c.ticket_medio)}</td>
                      <td className="px-3 py-1.5 text-slate-600">{c.ultima_compra}</td>
                      <td className="px-3 py-1.5 text-right text-slate-500">
                        {c.dias_sem_comprar}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Todo relatório tem botão <strong>Baixar CSV</strong> — abre no Excel com acento correto e
        separador de ponto e vírgula.
      </p>
    </div>
  )
}
