import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Cake,
  Check,
  Copy,
  MessageCircle,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Amostra = { nome: string; telefone: string; mensagem: string }
type Campanha = {
  id: string
  nome: string
  descricao: string
  publico: number
  disponivel: boolean
  motivo_ausencia: string
  mensagem_padrao: string
  amostra: Amostra[]
}
type Resp = {
  base: { contatos_total: number; elegiveis_whatsapp: number; fora: number }
  campanhas: Campanha[]
  observacao: string
}

function icone(id: string) {
  if (id.indexOf('aniversario') === 0) return Cake
  if (id.indexOf('carrinho') === 0) return ShoppingCart
  if (id.indexOf('primeira') === 0) return UserPlus
  if (id.indexOf('nunca') === 0) return UserMinus
  if (id.indexOf('novidade') === 0) return Sparkles
  return Users
}

function soDigitos(t: string) {
  return String(t || '').replace(/\D/g, '')
}

export default function Campanhas() {
  const { isAdmin } = useAuth()
  const [d, setD] = useState<Resp | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState('')
  const [aberta, setAberta] = useState<string>('')

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const r = (await pb.send('/backend/v1/crm/campanhas', { method: 'GET' })) as Resp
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

  function copiar(t: string, tag: string) {
    navigator.clipboard?.writeText(t)
    setCopiado(tag)
    setTimeout(() => setCopiado(''), 1600)
  }

  function abrirWhats(telefone: string, msg: string) {
    const dg = soDigitos(telefone)
    const num = dg.indexOf('55') === 0 ? dg : '55' + dg
    window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(msg), '_blank')
  }

  if (!isAdmin) {
    return (
      <div className="max-w-3xl">
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores montam campanhas.
        </div>
      </div>
    )
  }

  const ativas = (d?.campanhas || []).filter((c) => c.disponivel)
  const vazias = (d?.campanhas || []).filter((c) => !c.disponivel)

  return (
    <div className="max-w-4xl space-y-5">
      <PageTitle
        title="Campanhas"
        subtitle="Cada campanha nasce de um segmento com motivo — nada é disparo em massa"
        action={{ label: 'Atualizar', onClick: carregar }}
      />

      {carregando ? <p className="text-sm text-muted-foreground">Montando as campanhas…</p> : null}
      {erro ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {erro}
        </div>
      ) : null}

      {d ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Base total</p>
              <p className="text-lg font-semibold">{d.base.contatos_total}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Faláveis no WhatsApp
              </p>
              <p className="text-lg font-semibold text-emerald-600">{d.base.elegiveis_whatsapp}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Campanhas ativas
              </p>
              <p className="text-lg font-semibold">{ativas.length}</p>
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4" />
              Nada é enviado por esta tela
            </p>
            <p className="mt-1 text-amber-800">
              Aqui você monta a lista e copia a mensagem. O envio é do atendimento — e o primeiro
              disparo de cada campanha precisa da sua aprovação.
            </p>
          </div>

          {/* campanhas ativas */}
          {ativas.map((c) => {
            const Icone = icone(c.id)
            const expandida = aberta === c.id
            return (
              <div key={c.id} className="rounded-xl border bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <Icone className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
                    <div className="min-w-0">
                      <p className="font-semibold">{c.nome}</p>
                      <p className="text-sm text-slate-600">{c.descricao}</p>
                    </div>
                  </div>
                  <Pill
                    label={`${c.publico} contato${c.publico > 1 ? 's' : ''}`}
                    className="bg-emerald-100 text-emerald-700"
                  />
                </div>

                <div className="mt-3 rounded-lg bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">Mensagem padrão</p>
                  <p className="mt-1 text-sm text-slate-700">{c.mensagem_padrao}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => copiar(c.mensagem_padrao, c.id)}
                    >
                      {copiado === c.id ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      Copiar mensagem
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setAberta(expandida ? '' : c.id)}
                    >
                      {expandida ? 'Ocultar' : `Ver ${c.amostra.length} contato(s)`}
                    </Button>
                  </div>
                </div>

                {expandida ? (
                  <div className="mt-2 space-y-1">
                    {c.amostra.map((a, i) => (
                      <div
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{a.nome}</p>
                          <p className="text-xs text-muted-foreground">{a.telefone}</p>
                        </div>
                        <div className="flex gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => copiar(a.mensagem, 'm' + i)}
                          >
                            <Copy className="h-3 w-3" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => abrirWhats(a.telefone, a.mensagem)}
                          >
                            <MessageCircle className="h-3 w-3" />
                            WhatsApp
                          </Button>
                        </div>
                      </div>
                    ))}
                    {c.publico > c.amostra.length ? (
                      <p className="text-xs text-muted-foreground">
                        Mostrando {c.amostra.length} de {c.publico}. A lista completa sai por CSV.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })}

          {/* campanhas sem publico */}
          {vazias.length ? (
            <div className="rounded-xl border bg-white p-4">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Campanhas sem público hoje
              </h2>
              <div className="mt-2 space-y-2">
                {vazias.map((c) => (
                  <div key={c.id} className="rounded-lg bg-slate-50 px-3 py-2">
                    <p className="text-sm font-medium text-slate-700">{c.nome}</p>
                    <p className="text-xs text-slate-500">
                      {c.motivo_ausencia || 'Sem público no momento.'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
            <p className="mb-2 font-medium text-slate-700">Como o público é calculado</p>
            <ul className="list-disc space-y-1 pl-4">
              <li>
                Elegível = tem telefone e o nome indica pessoa (fora interno, fornecedor e “Cliente”
                vazio).
              </li>
              <li>“Comprou uma vez” usa a contagem real de pedidos do CRM, não estimativa.</li>
              <li>“Novidade por categoria” cruza item do pedido com a categoria do produto.</li>
              <li>Aniversário depende de data de nascimento — hoje nenhum contato tem.</li>
            </ul>
          </div>

          <Button variant="outline" size="sm" onClick={carregar} disabled={carregando}>
            <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
            Recalcular campanhas
          </Button>
        </>
      ) : null}
    </div>
  )
}
