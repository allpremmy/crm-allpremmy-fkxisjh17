import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Copy,
  Gift,
  Percent,
  RefreshCw,
  Send,
  Ticket,
  Users,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Elegivel = {
  contact_id: string
  nome: string
  telefone: string
  qtd_compras: number
  dias_sem_comprar: number
  ticket_medio: number
  desconto_estimado: number
  mensagem: string
}

type Elegiveis = {
  regra: { desconto_pct: number; desconto_teto: number; validade_dias: number; criterio: string }
  elegiveis: number
  lista: Elegivel[]
}

type Cupom = {
  id: string
  codigo: string
  cliente: string
  regra: string
  status: string
  desconto_pct: number
  desconto_teto: number
  emitido_em: string
  expira_em: string
  usado_em: string
  valor_desconto_aplicado: number
}

type Resumo = {
  regra: { desconto_pct: number; desconto_teto: number; validade_dias: number }
  emitidos: number
  usados: number
  ativos: number
  vencidos: number
  taxa_uso_pct: number
  desconto_total_concedido: number
  lista?: Cupom[]
}

function brl(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function soDigitos(t: string) {
  return String(t || '').replace(/\D/g, '')
}

export default function Cupons() {
  const { isAdmin } = useAuth()
  const [el, setEl] = useState<Elegiveis | null>(null)
  const [res, setRes] = useState<Resumo | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [msg, setMsg] = useState('')
  const [copiado, setCopiado] = useState('')
  const [emitindo, setEmitindo] = useState('')
  const [codigos, setCodigos] = useState<Record<string, string>>({})

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const [a, b] = await Promise.all([
        pb.send('/backend/v1/crm/cupons/elegiveis?limite=40', {
          method: 'GET',
        }) as Promise<Elegiveis>,
        pb.send('/backend/v1/crm/cupons/resumo', { method: 'GET' }) as Promise<Resumo>,
      ])
      setEl(a)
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
    if (!dg) return
    const num = dg.indexOf('55') === 0 ? dg : '55' + dg
    window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(texto), '_blank')
  }

  async function emitir(p: Elegivel) {
    setEmitindo(p.contact_id)
    setErro('')
    setMsg('')
    try {
      const r = await pb.send('/backend/v1/crm/cupons/emitir', {
        method: 'POST',
        body: { contact_id: p.contact_id, regra: 'recompra_90d' },
      })
      setCodigos((c) => ({ ...c, [p.contact_id]: r.codigo }))
      setMsg(
        r.ja_existia
          ? `Já existia cupom ativo para ${p.nome}: ${r.codigo}`
          : `Cupom ${r.codigo} emitido para ${p.nome}.`,
      )
      copiar(r.mensagem || '', 'msg-' + p.contact_id)
      await carregar()
    } catch (e) {
      setErro(getErrorMessage(e))
    } finally {
      setEmitindo('')
    }
  }

  const lista = el?.lista || []
  const cupons = res?.lista || []

  const porStatus = useMemo(() => {
    const g: Record<string, Cupom[]> = { ativo: [], usado: [], expirado: [], cancelado: [] }
    for (const c of cupons) {
      const k = g[c.status] ? c.status : 'ativo'
      g[k].push(c)
    }
    return g
  }, [cupons])

  if (!isAdmin) {
    return (
      <div className="max-w-3xl">
        <div className="rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          Apenas administradores gerenciam cupons.
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-4xl space-y-5">
      <PageTitle
        title="Cupom de recompra"
        subtitle="10% com teto de R$ 30 · nominal · uso único · 30 dias de validade"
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

      {/* números */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Emitidos</p>
          <p className="text-lg font-semibold">{res?.emitidos || 0}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Ativos</p>
          <p className="text-lg font-semibold text-emerald-600">{res?.ativos || 0}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Usados</p>
          <p className="text-lg font-semibold">{res?.usados || 0}</p>
          <p className="text-xs text-muted-foreground">{res?.taxa_uso_pct || 0}% de uso</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Desconto concedido
          </p>
          <p className="text-lg font-semibold">{brl(res?.desconto_total_concedido || 0)}</p>
        </div>
      </div>

      {/* regra */}
      <div className="rounded-xl border bg-white p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <Percent className="h-4 w-4" />
          A regra que está valendo
        </h2>
        <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
          <p>
            <span className="text-muted-foreground">Desconto: </span>
            <strong>{res?.regra.desconto_pct || 10}%</strong>
          </p>
          <p>
            <span className="text-muted-foreground">Teto por pedido: </span>
            <strong>{brl(res?.regra.desconto_teto || 30)}</strong>
          </p>
          <p>
            <span className="text-muted-foreground">Validade: </span>
            <strong>{res?.regra.validade_dias || 30} dias</strong>
          </p>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Exemplo: pedido de R$ 100 → desconto R$ 10 · pedido de R$ 500 → desconto R$ 30 (o teto
          trava). O cupom é nominal: um por cliente, uso único, não serve como cupom de vitrine.
        </p>
      </div>

      {/* elegíveis */}
      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold">
            <Users className="h-4 w-4" />
            Prontos para receber (D+90)
          </h2>
          <Pill label={`${el?.elegiveis || 0} cliente(s)`} className="bg-sky-100 text-sky-700" />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {el?.regra.criterio || 'Cliente com 1+ compra e entre 85 e 180 dias sem comprar.'}
        </p>

        <div className="mt-3 space-y-2">
          {lista.map((p) => {
            const codigo = codigos[p.contact_id]
            return (
              <div key={p.contact_id} className="rounded-lg border px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{p.nome}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.telefone || 'sem telefone'} · {p.qtd_compras} compra(s) ·{' '}
                      {p.dias_sem_comprar} dias sem comprar · ticket {brl(p.ticket_medio)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {codigo ? (
                      <>
                        <Pill label={codigo} className="bg-emerald-100 text-emerald-700" />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            copiar(
                              `Oi ${p.nome.split(' ')[0]}! Seu cupom da AllPremmy: ${codigo}. 10% de desconto, até R$ 30, válido por 30 dias. É só me passar o código quando fechar o pedido.`,
                              'c-' + p.contact_id,
                            )
                          }
                        >
                          {copiado === 'c-' + p.contact_id ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Mensagem
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            abrirWhats(
                              p.telefone,
                              `Oi ${p.nome.split(' ')[0]}! Seu cupom da AllPremmy: ${codigo}. 10% de desconto, até R$ 30, válido por 30 dias. É só me passar o código quando fechar o pedido.`,
                            )
                          }
                        >
                          <Send className="h-3 w-3" />
                          WhatsApp
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => copiar(p.mensagem, p.contact_id)}
                        >
                          {copiado === p.contact_id ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Copiar convite
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => emitir(p)}
                          disabled={emitindo === p.contact_id}
                        >
                          <Ticket className="h-3 w-3" />
                          {emitindo === p.contact_id
                            ? 'Emitindo…'
                            : `Emitir cupom (${brl(p.desconto_estimado)})`}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
          {!lista.length && !carregando ? (
            <p className="text-sm text-muted-foreground">
              Nenhum cliente no D+90 agora. A lista se forma quando um cliente que comprou completar
              85 dias sem voltar.
            </p>
          ) : null}
        </div>
      </div>

      {/* cupons emitidos */}
      {cupons.length ? (
        <div className="rounded-xl border bg-white">
          <div className="border-b px-4 py-3">
            <h2 className="flex items-center gap-2 font-semibold">
              <Gift className="h-4 w-4" />
              Cupons emitidos
            </h2>
          </div>
          <div className="max-h-[380px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Código</th>
                  <th className="px-3 py-2">Cliente</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Emitido</th>
                  <th className="px-3 py-2">Expira</th>
                  <th className="px-3 py-2 text-right">Desconto usado</th>
                </tr>
              </thead>
              <tbody>
                {cupons.map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="px-3 py-1.5 font-mono font-medium">{c.codigo}</td>
                    <td className="max-w-[200px] truncate px-3 py-1.5">{c.cliente || '—'}</td>
                    <td className="px-3 py-1.5">
                      <Pill
                        label={c.status}
                        className={
                          c.status === 'usado'
                            ? 'bg-emerald-100 text-emerald-700'
                            : c.status === 'ativo'
                              ? 'bg-sky-100 text-sky-700'
                              : c.status === 'expirado'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                        }
                      />
                    </td>
                    <td className="px-3 py-1.5 text-slate-600">{c.emitido_em || '—'}</td>
                    <td className="px-3 py-1.5 text-slate-600">{c.expira_em || '—'}</td>
                    <td className="px-3 py-1.5 text-right">
                      {c.valor_desconto_aplicado > 0 ? brl(c.valor_desconto_aplicado) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="rounded-xl border bg-white p-5 text-xs text-muted-foreground">
        <p className="mb-2 flex items-center gap-2 font-medium text-slate-700">
          <AlertTriangle className="h-4 w-4" />
          Como usar
        </p>
        <ul className="list-disc space-y-1 pl-4">
          <li>
            <strong>1.</strong> Cliente aparece na lista quando completa 85 dias sem comprar.
          </li>
          <li>
            <strong>2.</strong> Clique em <strong>Emitir cupom</strong> — o código é gerado e a
            mensagem já vai para a área de transferência.
          </li>
          <li>
            <strong>3.</strong> Envie pelo WhatsApp da loja ou clique em <strong>WhatsApp</strong>{' '}
            para abrir a conversa já com o texto.
          </li>
          <li>
            <strong>4.</strong> Quando o cliente fechar o pedido, valide o código na conversa. O
            cupom vira <strong>usado</strong> e não pode ser reaproveitado.
          </li>
          <li>
            Cliente que já tem cupom ativo <strong>não recebe outro</strong> — o sistema devolve o
            existente.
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
