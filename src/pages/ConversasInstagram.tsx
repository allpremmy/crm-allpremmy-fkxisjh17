import { useEffect, useState } from 'react'
import { AlertTriangle, Check, Clock, Instagram, MessageCircle, RefreshCw } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Item = {
  id: string
  thread_id: string
  usuario: string
  nome: string
  ultima_mensagem: string
  ultima_em: string
  horas_desde: number | null
  qtd: number
  status: string
  precisa_resposta: boolean
  ultima_de_mim: boolean
  janela_aberta: boolean
}

type Painel = {
  total_conversas: number
  precisam_resposta: number
  respondidas_por_mim: number
  proximas_de_vencer: number
  fora_da_janela: number
  lista_precisam: Item[]
  lista_aguardando: Item[]
  regra_meta: string
}

export default function ConversasInstagram() {
  const { isAdmin } = useAuth()
  const [d, setD] = useState<Painel | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [feito, setFeito] = useState('')

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const r = (await pb.send('/backend/v1/crm/instagram/painel', { method: 'GET' })) as Painel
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

  async function marcar(id: string, status: string) {
    try {
      await pb.send('/backend/v1/crm/instagram/marcar', { method: 'POST', body: { id, status } })
      setFeito(status === 'respondida' ? 'Marcada como respondida.' : 'Status atualizado.')
      setTimeout(() => setFeito(''), 2500)
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    }
  }

  function abrirInstagram(usuario: string) {
    if (!usuario) return
    window.open('https://instagram.com/direct/t/' + usuario, '_blank')
  }

  if (!isAdmin) {
    return (
      <div className="max-w-3xl">
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores veem as conversas.
        </div>
      </div>
    )
  }

  const precisam = d?.lista_precisam || []
  const aguardando = d?.lista_aguardando || []

  return (
    <div className="max-w-4xl space-y-5">
      <PageTitle
        title="Conversas do Instagram"
        subtitle="@allpremmyoficial · quem precisa de resposta agora"
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {carregando ? <p className="text-sm text-muted-foreground">Carregando…</p> : null}
      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}
      {feito ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <Check className="mr-1 inline h-4 w-4" />
          {feito}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Conversas</p>
          <p className="text-lg font-semibold">{d?.total_conversas || 0}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Precisam resposta</p>
          <p className="text-lg font-semibold text-rose-600">{d?.precisam_resposta || 0}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Perto de 24h</p>
          <p className="text-lg font-semibold text-amber-600">{d?.proximas_de_vencer || 0}</p>
          <p className="text-xs text-muted-foreground">responder hoje</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Fora da janela</p>
          <p className="text-lg font-semibold">{d?.fora_da_janela || 0}</p>
          <p className="text-xs text-muted-foreground">exige template pago</p>
        </div>
      </div>

      <div className="rounded-xl border bg-white p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <MessageCircle className="h-4 w-4 text-rose-600" />
          Precisam de resposta
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{d?.regra_meta || ''}</p>

        <div className="mt-3 space-y-2">
          {precisam.map((c) => (
            <div key={c.id} className="rounded-lg border px-3 py-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={'https://instagram.com/' + c.usuario}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium hover:underline"
                    >
                      @{c.usuario}
                    </a>
                    {c.janela_aberta ? (
                      <Pill
                        label={`${c.horas_desde}h · janela aberta`}
                        className={
                          (c.horas_desde || 0) >= 18
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-700'
                        }
                      />
                    ) : (
                      <Pill label="fora da janela de 24h" className="bg-slate-200 text-slate-700" />
                    )}
                    {c.qtd > 0 ? (
                      <span className="text-xs text-muted-foreground">{c.qtd} msg</span>
                    ) : null}
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-slate-700">
                    {c.ultima_mensagem || '(sem texto)'}
                  </p>
                  <p className="text-xs text-muted-foreground">{c.ultima_em}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="outline" size="sm" onClick={() => abrirInstagram(c.usuario)}>
                    <Instagram className="h-3 w-3" />
                    Abrir
                  </Button>
                  <Button size="sm" onClick={() => marcar(c.id, 'respondida')}>
                    <Check className="h-3 w-3" />
                    Respondida
                  </Button>
                </div>
              </div>
            </div>
          ))}
          {!precisam.length && !carregando ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma conversa esperando resposta. Tudo em dia.
            </p>
          ) : null}
        </div>
      </div>

      {aguardando.length ? (
        <div className="rounded-xl border bg-white p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <Clock className="h-4 w-4" />
            Aguardando o cliente
          </h2>
          <div className="mt-3 space-y-1">
            {aguardando.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between border-b py-1.5 text-sm last:border-0"
              >
                <span className="truncate">@{c.usuario}</span>
                <span className="ml-2 shrink-0 text-xs text-muted-foreground">{c.ultima_em}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
        <p className="mb-2 flex items-center gap-2 font-medium text-slate-700">
          <AlertTriangle className="h-4 w-4" />
          Como funciona
        </p>
        <ul className="list-disc space-y-1 pl-4">
          <li>
            O CRM **lê** as conversas do Instagram. Para responder, clique em <strong>Abrir</strong>{' '}
            — abre a conversa no Instagram.
          </li>
          <li>
            A Meta só permite resposta livre até <strong>24h</strong> depois da última mensagem do
            cliente. Depois disso, só com mensagem paga.
          </li>
          <li>
            Quando você responder, clique em <strong>Respondida</strong> para a conversa sair da
            lista.
          </li>
          <li>
            A sincronização é feita pelo JARVIS. Se a lista estiver vazia, peça a ele:{' '}
            <em>"sincronize o Instagram"</em>.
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
