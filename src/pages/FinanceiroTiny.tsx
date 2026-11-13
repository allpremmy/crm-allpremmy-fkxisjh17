import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Database, RefreshCw, XCircle } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Resumo = {
  http?: number
  erro?: string
  formato?: string
  qtd?: number
  tem_paginacao?: boolean
  total_declarado?: number | null
  campos?: string[]
  soma_valor?: number
  soma_saldo?: number
  vencidos_qtd?: number
  vencidos_valor?: number
  por_situacao?: Record<string, number>
  total_no_tiny?: number | null
  paginas_no_tiny?: number
  paginas_lidas?: number
  lidos?: number
  truncado?: boolean
}

type Probe = {
  etapa: string
  erro?: string
  contas_receber?: Resumo
  contas_pagar?: Resumo
}

function brl(v?: number) {
  if (v === undefined || v === null) return '—'
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function Bloco({ titulo, r }: { titulo: string; r?: Resumo }) {
  if (!r) return null
  const falhou = r.http !== 200
  return (
    <div className="rounded-xl border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{titulo}</h2>
        <Pill
          label={
            falhou
              ? `Erro HTTP ${r.http}`
              : r.total_no_tiny
                ? `${r.lidos} de ${r.total_no_tiny} títulos`
                : `${r.qtd} títulos`
          }
          className={falhou ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}
        />
      </div>

      {r.truncado ? (
        <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Existem mais títulos no Tiny do que caberia ler agora. Os totais abaixo somam {r.lidos}{' '}
          títulos ({r.paginas_lidas} páginas) — para o total completo é preciso continuar a leitura
          em outra rodada.
        </p>
      ) : null}

      {falhou ? (
        <p className="mt-3 rounded bg-rose-50 px-3 py-2 text-sm text-rose-700">{r.erro}</p>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Soma dos valores
            </p>
            <p className="text-lg font-semibold">{brl(r.soma_valor)}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Soma dos saldos</p>
            <p className="text-lg font-semibold">{brl(r.soma_saldo)}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Vencidos</p>
            <p className="text-lg font-semibold text-rose-600">
              {r.vencidos_qtd || 0} · {brl(r.vencidos_valor)}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Formato da resposta
            </p>
            <p className="text-sm font-medium">{r.formato}</p>
          </div>
        </div>
      )}

      {r.por_situacao && Object.keys(r.por_situacao).length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(r.por_situacao).map(([k, v]) => (
            <span key={k} className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
              {k}: {v}
            </span>
          ))}
        </div>
      ) : null}

      {r.campos && r.campos.length ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Campos que o Tiny devolveu ({r.campos.length})
          </summary>
          <p className="mt-1 break-words text-xs text-slate-600">{r.campos.join(', ')}</p>
        </details>
      ) : null}
    </div>
  )
}

export default function FinanceiroTiny() {
  const { isAdmin } = useAuth()
  const [dados, setDados] = useState<Probe | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')

  async function ler() {
    setCarregando(true)
    setErro('')
    setDados(null)
    try {
      const r = (await pb.send('/backend/v1/tiny/fin-probe', { method: 'GET' })) as Probe
      setDados(r)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (isAdmin) ler()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  const ok = dados?.etapa === 'ok'
  const semConexao = dados?.etapa === 'sem_conexao'

  return (
    <div className="max-w-3xl space-y-5">
      <PageTitle
        title="Financeiro do Tiny"
        subtitle="Leitura de contas a receber e a pagar — somente leitura, nada é alterado"
        action={{ label: 'Ler novamente', onClick: ler }}
      />

      {!isAdmin ? (
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores podem ler o financeiro do Tiny.
        </div>
      ) : null}

      {carregando ? (
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Consultando o Tiny… a primeira leitura pode levar alguns segundos.
        </div>
      ) : null}

      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}

      {semConexao ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
          <p className="flex items-center gap-2 font-medium text-amber-900">
            <AlertTriangle className="h-4 w-4" />
            Tiny ainda não autorizado
          </p>
          <p className="mt-1 text-sm text-amber-800">{dados?.erro}</p>
          <p className="mt-2 text-sm text-amber-800">
            Vá em <strong>Integrações</strong> e clique em <strong>Conectar Tiny</strong>.
          </p>
        </div>
      ) : null}

      {dados?.etapa && dados.etapa !== 'ok' && !semConexao ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="font-medium">Etapa: {dados.etapa}</p>
          {dados.erro ? <p className="mt-1">{dados.erro}</p> : null}
        </div>
      ) : null}

      {ok ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <p className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4" />
            Leitura concluída — nada foi alterado no Tiny nem no CRM
          </p>
        </div>
      ) : null}

      <Bloco titulo="Contas a receber" r={dados?.contas_receber} />
      <Bloco titulo="Contas a pagar" r={dados?.contas_pagar} />

      {dados?.contas_receber?.http && dados.contas_receber.http !== 200 ? (
        <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
          <p className="flex items-center gap-2 font-medium text-slate-700">
            <XCircle className="h-4 w-4" />
            Se o erro for de permissão
          </p>
          <p className="mt-1">
            Significa que o aplicativo do Tiny criado para o CRM não tem os módulos financeiros
            liberados. No Tiny, abra o aplicativo em Configurações → Aplicativos e marque as
            permissões de <strong>contas a receber</strong> e <strong>contas a pagar</strong> em
            modo leitura.
          </p>
        </div>
      ) : null}

      <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
        <p className="mb-2 flex items-center gap-2 font-medium text-slate-700">
          <Database className="h-4 w-4" />
          O que esta tela faz
        </p>
        <ul className="list-disc space-y-1 pl-4">
          <li>
            Consulta o Tiny com duas leituras: contas a receber e contas a pagar (até 100 títulos
            cada).
          </li>
          <li>Não cria, não altera e não dá baixa em nada — nem no Tiny, nem no CRM.</li>
          <li>Não mostra nome de cliente nem CNPJ: apenas totais, contagens e situação.</li>
          <li>Serve para descobrir o formato real da resposta antes de qualquer importação.</li>
        </ul>
      </div>
    </div>
  )
}
