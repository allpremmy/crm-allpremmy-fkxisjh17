import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Item = {
  id: string
  numero_documento: string
  nome: string
  descricao: string
  categoria: string
  data: string
  vencimento: string
  competencia: string
  situacao: string
  valor: number
  saldo: number
  dias_atraso: number
  quitado: boolean
}

type Resp = {
  etapa: string
  tipo?: string
  quantidade?: number
  total_declarado?: number | null
  itens?: Item[]
  erro?: string
  http?: number
}

function brl(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function dataBR(iso: string) {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  if (!a || !m || !d) return iso
  return `${d}/${m}/${a}`
}

export default function ContasTiny() {
  const { isAdmin } = useAuth()
  const [tipo, setTipo] = useState<'pagar' | 'receber'>('pagar')
  const [dados, setDados] = useState<Resp | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [filtro, setFiltro] = useState<'todos' | 'atrasados' | 'abertos'>('todos')

  async function carregar(t = tipo) {
    setCarregando(true)
    setErro('')
    setDados(null)
    try {
      const r = (await pb.send(`/backend/v1/tiny/fin-lista?tipo=${t}`, { method: 'GET' })) as Resp
      setDados(r)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (isAdmin) carregar(tipo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, tipo])

  const itens = dados?.itens || []

  const visiveis = useMemo(() => {
    if (filtro === 'atrasados') return itens.filter((i) => i.dias_atraso > 0)
    if (filtro === 'abertos') return itens.filter((i) => !i.quitado)
    return itens
  }, [itens, filtro])

  const totais = useMemo(() => {
    let aberto = 0
    let atrasado = 0
    let qtdAtrasados = 0
    for (const i of itens) {
      if (!i.quitado) aberto += i.saldo
      if (i.dias_atraso > 0) {
        atrasado += i.saldo
        qtdAtrasados++
      }
    }
    return { aberto, atrasado, qtdAtrasados }
  }, [itens])

  if (!isAdmin) {
    return (
      <div className="max-w-3xl">
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores podem ver as contas do Tiny.
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-5xl space-y-5">
      <PageTitle
        title="Contas do Tiny"
        subtitle="Título por título, para conferir e alinhar — somente leitura"
        action={{ label: 'Atualizar', onClick: () => carregar() }}
      />

      <div className="flex flex-wrap gap-2">
        <Button variant={tipo === 'pagar' ? 'default' : 'outline'} onClick={() => setTipo('pagar')}>
          <ArrowDownCircle className="h-4 w-4" />
          Contas a pagar
        </Button>
        <Button
          variant={tipo === 'receber' ? 'default' : 'outline'}
          onClick={() => setTipo('receber')}
        >
          <ArrowUpCircle className="h-4 w-4" />
          Contas a receber
        </Button>
      </div>

      {carregando ? (
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Consultando o Tiny…
        </div>
      ) : null}

      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}

      {dados?.etapa && dados.etapa !== 'ok' ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="font-medium">
            {dados.etapa === 'sem_conexao' ? 'Tiny não autorizado' : 'Erro na leitura'}
          </p>
          {dados.erro ? <p className="mt-1">{dados.erro}</p> : null}
        </div>
      ) : null}

      {dados?.etapa === 'ok' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Em aberto</p>
              <p className="text-lg font-semibold">{brl(totais.aberto)}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Vencido</p>
              <p className="text-lg font-semibold text-rose-600">{brl(totais.atrasado)}</p>
              <p className="text-xs text-muted-foreground">{totais.qtdAtrasados} títulos</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Lidos do Tiny</p>
              <p className="text-lg font-semibold">
                {dados.quantidade}
                {dados.total_declarado ? ` de ${dados.total_declarado}` : ''}
              </p>
              {dados.total_declarado &&
              dados.quantidade &&
              dados.quantidade < dados.total_declarado ? (
                <p className="text-xs text-amber-700">há mais títulos além destes</p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(['todos', 'atrasados', 'abertos'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFiltro(f)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  filtro === f ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {f === 'todos' ? 'Todos' : f === 'atrasados' ? 'Só atrasados' : 'Só em aberto'}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2">Vencimento</th>
                  <th className="px-3 py-2">{tipo === 'pagar' ? 'Fornecedor' : 'Cliente'}</th>
                  <th className="px-3 py-2">Descrição</th>
                  <th className="px-3 py-2">Categoria</th>
                  <th className="px-3 py-2 text-right">Saldo</th>
                  <th className="px-3 py-2">Situação</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map((i) => (
                  <tr
                    key={i.id}
                    className={`border-b last:border-0 ${i.dias_atraso > 0 ? 'bg-rose-50/40' : ''}`}
                  >
                    <td className="whitespace-nowrap px-3 py-2">
                      {dataBR(i.vencimento)}
                      {i.dias_atraso > 0 ? (
                        <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                          {i.dias_atraso}d atraso
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{i.nome || '—'}</p>
                      {i.numero_documento ? (
                        <p className="text-xs text-muted-foreground">doc {i.numero_documento}</p>
                      ) : null}
                    </td>
                    <td className="max-w-[240px] truncate px-3 py-2 text-slate-600">
                      {i.descricao || '—'}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{i.categoria || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      {brl(i.saldo)}
                    </td>
                    <td className="px-3 py-2">
                      {i.quitado ? (
                        <Pill
                          label={i.situacao || 'quitado'}
                          className="bg-emerald-100 text-emerald-700"
                        />
                      ) : i.dias_atraso > 0 ? (
                        <Pill label="vencido" className="bg-rose-100 text-rose-700" />
                      ) : (
                        <Pill
                          label={i.situacao || 'aberto'}
                          className="bg-amber-100 text-amber-800"
                        />
                      )}
                    </td>
                  </tr>
                ))}
                {!visiveis.length ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-sm text-muted-foreground">
                      Nenhum título neste filtro.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
            <p className="mb-2 flex items-center gap-2 font-medium text-slate-700">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Esta tela não altera nada
            </p>
            <ul className="list-disc space-y-1 pl-4">
              <li>Lê até 100 títulos por vez direto do Tiny, em modo somente leitura.</li>
              <li>Não dá baixa, não edita, não apaga — nem no Tiny, nem no CRM.</li>
              <li>
                O campo <strong>Categoria</strong> vazio é justamente o que precisa ser alinhado:
                sem ela o DRE não fecha e o contador trabalha no escuro.
              </li>
            </ul>
          </div>
        </>
      ) : null}

      {dados?.etapa === 'ok' && dados.erro ? (
        <p className="flex items-start gap-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {dados.erro}
        </p>
      ) : null}

      {carregando ? <RefreshCw className="hidden" /> : null}
    </div>
  )
}
