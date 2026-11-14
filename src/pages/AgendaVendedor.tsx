import { useEffect, useState } from 'react'
import {
  Check,
  ChevronRight,
  Copy,
  MessageCircle,
  Phone,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Item = {
  prioridade: number
  id: string
  nome: string
  telefone: string
  cidade: string
  pedidos: number
  total_gasto: number
  dias_sem_comprar: number
  ultima_compra: string
  segmento: string
  motivo: string
  mensagem: string
  potencial: number
  etiquetas: string
}

type Agenda = {
  data: string
  limite: number
  total_candidatos: number
  lista: Item[]
  resumo: {
    contatados_hoje: number
    potencial_total_lista: number
    ticket_medio_base: number
    descartados: {
      sem_telefone: number
      contatado_recente: number
      sem_motivo: number
      interno: number
    }
  }
}

type Desempenho = {
  periodo_dias: number
  contatos_registrados: number
  contatos_unicos: number
  clientes_que_compraram: number
  taxa_conversao_pct: number
  receita_influenciada: number
  pedidos_influenciados: number
}

function brl(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function soDigitos(t: string) {
  return String(t || '').replace(/\D/g, '')
}

export default function AgendaVendedor() {
  const { user, isAdmin } = useAuth()
  const [dados, setDados] = useState<Agenda | null>(null)
  const [desempenho, setDesempenho] = useState<Desempenho | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [limite, setLimite] = useState('12')
  const [feitos, setFeitos] = useState<Record<string, boolean>>({})
  const [copiado, setCopiado] = useState('')
  const [busca, setBusca] = useState('')

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const [a, d] = await Promise.all([
        pb.send(`/backend/v1/crm/agenda?limite=${limite}`, { method: 'GET' }) as Promise<Agenda>,
        pb.send('/backend/v1/crm/agenda/desempenho?dias=30', {
          method: 'GET',
        }) as Promise<Desempenho>,
      ])
      setDados(a)
      setDesempenho(d)
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function marcar(item: Item) {
    try {
      await pb.send('/backend/v1/crm/agenda/contatei', {
        method: 'POST',
        body: { contact_id: item.id, canal: 'whatsapp', motivo: item.motivo },
      })
      setFeitos((f) => ({ ...f, [item.id]: true }))
    } catch (e) {
      setErro(getErrorMessage(e))
    }
  }

  function copiar(texto: string, tag: string) {
    navigator.clipboard?.writeText(texto)
    setCopiado(tag)
    setTimeout(() => setCopiado(''), 1600)
  }

  function abrirWhats(item: Item) {
    const d = soDigitos(item.telefone)
    const num = d.indexOf('55') === 0 ? d : '55' + d
    window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(item.mensagem), '_blank')
  }

  const lista = (dados?.lista || []).filter((i) => {
    const q = busca.trim().toLowerCase()
    if (!q) return true
    return i.nome.toLowerCase().includes(q) || soDigitos(i.telefone).includes(soDigitos(q))
  })

  const feitosCount = Object.keys(feitos).filter((k) => feitos[k]).length

  return (
    <div className="max-w-4xl space-y-5">
      <PageTitle
        title="Agenda do dia"
        subtitle="Quem ligar hoje, por quê, e a mensagem pronta"
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {/* resumo do dia */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Na lista</p>
          <p className="text-lg font-semibold">{lista.length}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Contatados</p>
          <p className="text-lg font-semibold text-emerald-600">{feitosCount}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Potencial da lista
          </p>
          <p className="text-lg font-semibold">{brl(dados?.resumo.potencial_total_lista || 0)}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Fila total</p>
          <p className="text-lg font-semibold">{dados?.total_candidatos || 0}</p>
        </div>
      </div>

      {desempenho ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium text-sky-900">
            <TrendingUp className="h-4 w-4" />
            Últimos {desempenho.periodo_dias} dias
          </p>
          <p className="mt-1 text-sky-800">
            {desempenho.contatos_unicos} contato(s) feito(s) · {desempenho.clientes_que_compraram}{' '}
            compraram depois · <strong>{desempenho.taxa_conversao_pct}% de conversão</strong> ·{' '}
            <strong>{brl(desempenho.receita_influenciada)}</strong> em receita influenciada
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar nome ou telefone"
            className="w-56"
          />
        </div>
        <select
          value={limite}
          onChange={(e) => setLimite(e.target.value)}
          className="rounded-md border bg-white px-3 py-2 text-sm"
        >
          <option value="8">8 por dia</option>
          <option value="12">12 por dia</option>
          <option value="20">20 por dia</option>
          <option value="30">30 por dia</option>
        </select>
        <Button variant="outline" size="sm" onClick={carregar} disabled={carregando}>
          {carregando ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <Users className="h-4 w-4" />
          )}
          Recalcular
        </Button>
      </div>

      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}
      {carregando ? <p className="text-sm text-muted-foreground">Montando a agenda…</p> : null}

      <div className="space-y-3">
        {lista.map((item, idx) => {
          const feito = !!feitos[item.id]
          return (
            <div
              key={item.id}
              className={`rounded-xl border p-4 ${feito ? 'border-emerald-200 bg-emerald-50/40' : 'bg-white'}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                      {idx + 1}
                    </span>
                    <p className="truncate font-semibold">{item.nome || 'Sem nome'}</p>
                    {item.pedidos > 0 ? (
                      <Pill
                        label={`${item.pedidos} compra${item.pedidos > 1 ? 's' : ''}`}
                        className="bg-violet-100 text-violet-700"
                      />
                    ) : (
                      <Pill label="prospect" className="bg-slate-100 text-slate-600" />
                    )}
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{item.motivo}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {item.telefone}
                    {item.total_gasto > 0 ? ` · já gastou ${brl(item.total_gasto)}` : ''}
                    {item.potencial > 0 ? ` · potencial ${brl(item.potencial)}` : ''}
                  </p>
                </div>
                {feito ? (
                  <Pill label="Contatado ✓" className="bg-emerald-100 text-emerald-700" />
                ) : null}
              </div>

              <div className="mt-3 rounded-lg bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-500">Mensagem pronta</p>
                <p className="mt-1 text-sm text-slate-700">{item.mensagem}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copiar(item.mensagem, item.id)}
                  >
                    {copiado === item.id ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Copiar
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => abrirWhats(item)}>
                    <MessageCircle className="h-3 w-3" />
                    Abrir WhatsApp
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copiar(item.telefone, 'f' + item.id)}
                  >
                    <Phone className="h-3 w-3" />
                    {copiado === 'f' + item.id ? 'Copiado' : 'Copiar telefone'}
                  </Button>
                  {!feito ? (
                    <Button size="sm" onClick={() => marcar(item)}>
                      <Check className="h-3 w-3" />
                      Contatei
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          )
        })}
        {!carregando && !lista.length ? (
          <div className="rounded-xl border bg-white p-8 text-center text-sm text-muted-foreground">
            Nenhum contato com motivo para abordar agora. Tudo em dia — ou falta histórico de compra
            para gerar motivo.
          </div>
        ) : null}
      </div>

      {dados ? (
        <p className="text-xs text-muted-foreground">
          Ficaram fora da lista: {dados.resumo.descartados.sem_telefone} sem telefone ·{' '}
          {dados.resumo.descartados.contatado_recente} contatados nos últimos 7 dias ·{' '}
          {dados.resumo.descartados.interno} contatos internos ·{' '}
          {dados.resumo.descartados.sem_motivo} sem motivo ainda.
        </p>
      ) : null}

      {!isAdmin ? (
        <p className="text-xs text-muted-foreground">
          Você está logado como {user?.name || 'vendedor'} — marcar “contatei” registra no seu nome.
        </p>
      ) : null}
    </div>
  )
}
