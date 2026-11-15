import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Copy,
  MessageCircle,
  RefreshCw,
  Send,
  Star,
  ThumbsUp,
  TrendingUp,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Pendente = {
  order_id: string
  contact_id: string
  numero_pedido: string
  nome: string
  telefone: string
  dias_desde_compra: number
  mensagem: string
}
type Pendentes = { dias_espera: number; pendentes: number; lista: Pendente[]; observacao: string }
type Resumo = {
  periodo_dias: number
  enviadas: number
  respondidas: number
  taxa_resposta_pct: number
  nps: number | null
  nota_media: number | null
  distribuicao: { detratores: number; neutros: number; promotores: number }
  detratores_sem_tarefa: number
  comentarios_detratores: { nota: number; comentario: string; quando: string }[]
  observacao: string
}

function soDigitos(t: string) {
  return String(t || '').replace(/\D/g, '')
}

export default function PosVendaNps() {
  const { isAdmin } = useAuth()
  const [pend, setPend] = useState<Pendentes | null>(null)
  const [res, setRes] = useState<Resumo | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [msg, setMsg] = useState('')
  const [copiado, setCopiado] = useState('')
  const [respondendo, setRespondendo] = useState('')
  const [nota, setNota] = useState('')
  const [comentario, setComentario] = useState('')
  const [resultado, setResultado] = useState<{
    classificacao: string
    resposta_sugerida: string
    tarefa_dono_criada: boolean
  } | null>(null)

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const [a, b] = await Promise.all([
        pb.send('/backend/v1/crm/nps/pendentes?limite=15', { method: 'GET' }) as Promise<Pendentes>,
        pb.send('/backend/v1/crm/nps/resumo?dias=90', { method: 'GET' }) as Promise<Resumo>,
      ])
      setPend(a)
      setRes(b)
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

  function copiar(t: string, tag: string) {
    navigator.clipboard?.writeText(t)
    setCopiado(tag)
    setTimeout(() => setCopiado(''), 1600)
  }

  function abrirWhats(telefone: string, texto: string) {
    const dg = soDigitos(telefone)
    const num = dg.indexOf('55') === 0 ? dg : '55' + dg
    window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(texto), '_blank')
  }

  async function marcarEnviado(p: Pendente) {
    try {
      await pb.send('/backend/v1/crm/nps/enviar', {
        method: 'POST',
        body: { order_id: p.order_id, contact_id: p.contact_id, canal: 'whatsapp' },
      })
      setMsg(`Pesquisa registrada para ${p.nome}.`)
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    }
  }

  async function iniciarResposta(p: Pendente) {
    try {
      const r = await pb.send('/backend/v1/crm/nps/enviar', {
        method: 'POST',
        body: { order_id: p.order_id, contact_id: p.contact_id, canal: 'whatsapp' },
      })
      setRespondendo(r.id)
      setNota('')
      setComentario('')
      setResultado(null)
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    }
  }

  async function gravarResposta() {
    const n = parseInt(nota, 10)
    if (isNaN(n) || n < 0 || n > 10) {
      setErro('Nota de 0 a 10.')
      return
    }
    try {
      const r = await pb.send('/backend/v1/crm/nps/responder', {
        method: 'POST',
        body: { id: respondendo, nota: n, comentario },
      })
      setResultado(r)
      setMsg('Resposta gravada.')
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    }
  }

  if (!isAdmin) {
    return (
      <div className="max-w-3xl">
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores acessam o pós-venda.
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-4xl space-y-5">
      <PageTitle
        title="Pós-venda e NPS"
        subtitle="Pesquisa 3 dias após a entrega · detrator vira tarefa do dono no mesmo dia"
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {carregando ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}
      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}
      {msg ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <Check className="mr-1 inline h-4 w-4" />
          {msg}
        </div>
      ) : null}

      {/* resumo */}
      {res ? (
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl border bg-white p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">NPS (90 dias)</p>
            <p
              className={`text-2xl font-semibold ${
                res.nps === null
                  ? 'text-slate-400'
                  : res.nps >= 50
                    ? 'text-emerald-600'
                    : res.nps >= 0
                      ? 'text-amber-600'
                      : 'text-rose-600'
              }`}
            >
              {res.nps === null ? '—' : res.nps}
            </p>
          </div>
          <div className="rounded-xl border bg-white p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Enviadas</p>
            <p className="text-lg font-semibold">{res.enviadas}</p>
          </div>
          <div className="rounded-xl border bg-white p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Respondidas</p>
            <p className="text-lg font-semibold">
              {res.respondidas}
              <span className="ml-1 text-xs text-muted-foreground">({res.taxa_resposta_pct}%)</span>
            </p>
          </div>
          <div className="rounded-xl border bg-white p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Nota média</p>
            <p className="text-lg font-semibold">
              {res.nota_media === null ? '—' : res.nota_media}
            </p>
          </div>
        </div>
      ) : null}

      {res && res.detratores_sem_tarefa > 0 ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" />
            {res.detratores_sem_tarefa} detrator(es) sem tarefa de retorno
          </p>
          <p className="mt-1">
            Detrator sem resposta vira avaliação 1 estrela no Google. Prioridade máxima.
          </p>
        </div>
      ) : null}

      {/* pendentes */}
      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold">
            <Send className="h-4 w-4" />
            Prontos para receber a pesquisa
          </h2>
          <Pill label={`${pend?.pendentes || 0} pendentes`} className="bg-sky-100 text-sky-700" />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Pedido entregue há {pend?.dias_espera || 3}+ dias, com telefone e que ainda não recebeu
          pesquisa. Tempo suficiente para o cliente usar a peça.
        </p>

        <div className="mt-3 space-y-2">
          {(pend?.lista || []).map((p) => (
            <div key={p.order_id} className="rounded-lg border px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{p.nome}</p>
                  <p className="text-xs text-muted-foreground">
                    pedido {p.numero_pedido} · {p.telefone} · comprou há {p.dias_desde_compra} dias
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copiar(p.mensagem, p.order_id)}
                  >
                    {copiado === p.order_id ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Copiar
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => abrirWhats(p.telefone, p.mensagem)}
                  >
                    <MessageCircle className="h-3 w-3" />
                    Enviar
                  </Button>
                  <Button size="sm" onClick={() => iniciarResposta(p)}>
                    <Star className="h-3 w-3" />
                    Registrar resposta
                  </Button>
                </div>
              </div>
            </div>
          ))}
          {!pend?.lista?.length && !carregando ? (
            <p className="text-sm text-muted-foreground">
              Nenhum pedido pendente de pesquisa agora. Nova lista se forma quando novos pedidos
              forem entregues.
            </p>
          ) : null}
        </div>
      </div>

      {/* registrar resposta */}
      {respondendo ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-5">
          <h2 className="font-semibold text-sky-900">Registrar a nota do cliente</h2>
          <p className="mt-1 text-sm text-sky-800">
            Pergunte: "De 0 a 10, qual a chance de você indicar a gente para um amigo?"
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div>
              <label className="text-xs font-medium text-sky-900">Nota (0 a 10)</label>
              <Input
                type="number"
                min={0}
                max={10}
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                className="w-24"
                placeholder="0-10"
              />
            </div>
            <div className="min-w-0 flex-1">
              <label className="text-xs font-medium text-sky-900">Comentário (opcional)</label>
              <Input
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                placeholder="O que o cliente disse"
              />
            </div>
            <Button onClick={gravarResposta} disabled={!nota}>
              <Star className="h-4 w-4" />
              Gravar
            </Button>
            <Button variant="outline" onClick={() => setRespondendo('')}>
              Cancelar
            </Button>
          </div>

          {resultado ? (
            <div
              className={`mt-3 rounded-lg p-3 text-sm ${
                resultado.classificacao === 'detrator'
                  ? 'bg-rose-100 text-rose-800'
                  : resultado.classificacao === 'promotor'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
              }`}
            >
              <p className="font-medium">
                {resultado.classificacao === 'detrator'
                  ? '⚠️ DETRATOR — tarefa criada para o dono com prazo de hoje'
                  : resultado.classificacao === 'promotor'
                    ? '✅ PROMOTOR — peça avaliação no Google'
                    : '😐 NEUTRO — pergunte o que faltou para 10'}
              </p>
              {resultado.tarefa_dono_criada ? (
                <p className="mt-1 text-xs">Aparece em Tarefas. Ligar em até 24h.</p>
              ) : null}
              <div className="mt-2 rounded bg-white/60 p-2">
                <p className="text-xs font-medium">Resposta pronta para enviar</p>
                <p className="mt-1">{resultado.resposta_sugerida}</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => copiar(resultado.resposta_sugerida, 'resp')}
                >
                  <Copy className="h-3 w-3" />
                  {copiado === 'resp' ? 'Copiado' : 'Copiar resposta'}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* comentarios de detrator */}
      {res?.comentarios_detratores?.length ? (
        <div className="rounded-xl border bg-white p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <ThumbsUp className="h-4 w-4" />
            O que os detratores disseram
          </h2>
          <div className="mt-2 space-y-2">
            {res.comentarios_detratores.map((c, i) => (
              <div key={i} className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
                <p className="font-medium">
                  Nota {c.nota}/10 {c.quando ? `· ${c.quando}` : ''}
                </p>
                <p className="mt-0.5">{c.comentario || '(sem comentário)'}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
        <p className="mb-2 flex items-center gap-2 font-medium text-slate-700">
          <TrendingUp className="h-4 w-4" />
          Como o NPS é calculado
        </p>
        <ul className="list-disc space-y-1 pl-4">
          <li>NPS = % de promotores (9–10) menos % de detratores (0–6). Vai de −100 a +100.</li>
          <li>Acima de 50 é excelente em varejo. Negativo exige ação imediata.</li>
          <li>Nota 7–8 é neutro: não conta no NPS, mas entra em follow-up.</li>
          <li>
            A pesquisa sai <strong>3 dias após a entrega</strong>, não no dia da compra — é o tempo
            de usar.
          </li>
        </ul>
      </div>

      <Button variant="outline" size="sm" onClick={carregar} disabled={carregando}>
        <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
        Atualizar
      </Button>
    </div>
  )
}
