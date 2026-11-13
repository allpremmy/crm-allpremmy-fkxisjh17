import { useMemo, useState } from 'react'
import { BadgeCheck, Search, Store, X } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth, type AuthUser } from '@/lib/auth'
import { fmtDate } from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Empty, PageTitle, Pill, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Tab = 'pendentes' | 'aprovados' | 'varejo'

export default function Revendedores() {
  const { isAdmin } = useAuth()
  const { items, loading, reload } = useList<AuthUser & Record<string, any>>('users', {
    sort: '-created',
  })
  const [tab, setTab] = useState<Tab>('pendentes')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState('')

  const grupos = useMemo(() => {
    const term = q.trim().toLowerCase()
    const pass = (u: any) =>
      !term ||
      [u.name, u.email, u.company, u.city, u.doc]
        .filter(Boolean)
        .some((v: string) => String(v).toLowerCase().includes(term))

    const lista = items.filter(pass)
    return {
      pendentes: lista.filter(
        (u: any) => u.tier === 'revendedor' && !u.tier_approved && u.tier_requested_at,
      ),
      aprovados: lista.filter((u: any) => u.tier === 'revendedor' && u.tier_approved),
      varejo: lista.filter((u: any) => (u.tier || 'varejo') === 'varejo'),
    }
  }, [items, q])

  async function aprovar(u: any) {
    setBusy(u.id)
    try {
      await pb.collection('users').update(u.id, {
        tier: 'revendedor',
        tier_approved: true,
        tier_approved_at: new Date().toISOString(),
      })
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    } finally {
      setBusy('')
    }
  }

  async function recusar(u: any) {
    if (!window.confirm(`Recusar o pedido de revenda de ${u.name || u.email}?`)) return
    setBusy(u.id)
    try {
      await pb.collection('users').update(u.id, {
        tier: 'varejo',
        tier_approved: false,
        tier_requested_at: null,
      })
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    } finally {
      setBusy('')
    }
  }

  async function removerAcesso(u: any) {
    if (!window.confirm(`Tirar o desconto de revenda de ${u.name || u.email}?`)) return
    setBusy(u.id)
    try {
      await pb.collection('users').update(u.id, { tier: 'varejo', tier_approved: false })
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    } finally {
      setBusy('')
    }
  }

  if (!isAdmin) {
    return (
      <div className="space-y-5">
        <PageTitle title="Revendedores" subtitle="Acesso restrito ao administrador" />
        <Empty>Somente um administrador aprova pedidos de revenda.</Empty>
      </div>
    )
  }

  const atual = grupos[tab]
  const abas: { key: Tab; label: string; n: number }[] = [
    { key: 'pendentes', label: 'Pedidos de revenda', n: grupos.pendentes.length },
    { key: 'aprovados', label: 'Aprovados', n: grupos.aprovados.length },
    { key: 'varejo', label: 'Clientes', n: grupos.varejo.length },
  ]

  return (
    <div className="space-y-5">
      <PageTitle
        title="Revendedores"
        subtitle="Quem compra no app pede acesso de revenda aqui — aprovado, passa a ver o preço de atacado"
      />

      <div className="flex flex-wrap items-center gap-2">
        {abas.map((a) => (
          <button
            key={a.key}
            onClick={() => setTab(a.key)}
            className={
              tab === a.key
                ? 'rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white'
                : 'rounded-full border bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50'
            }
          >
            {a.label} <span className="opacity-70">{a.n}</span>
          </button>
        ))}
        <div className="relative ml-auto w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar nome, empresa, CNPJ…"
            className="pl-9"
          />
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : atual.length === 0 ? (
        <Empty>
          {tab === 'pendentes'
            ? 'Nenhum pedido de revenda aguardando. Quando um cliente pedir pelo app, aparece aqui.'
            : 'Nada por aqui.'}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          {atual.map((u: any) => (
            <Row key={u.id}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{u.name || u.email.split('@')[0]}</p>
                  {u.tier_approved ? (
                    <Pill label="Revenda aprovada" className="bg-emerald-50 text-emerald-700" />
                  ) : u.tier === 'revendedor' ? (
                    <Pill label="Aguardando aprovação" className="bg-amber-50 text-amber-800" />
                  ) : (
                    <Pill label="Varejo" className="bg-slate-100 text-slate-600" />
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {[u.company, u.doc, u.city, u.phone, u.email].filter(Boolean).join(' · ')}
                </p>
                {u.tier_requested_at ? (
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Pedido em {fmtDate(u.tier_requested_at)}
                  </p>
                ) : null}
              </div>

              {tab === 'pendentes' ? (
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={() => aprovar(u)} disabled={busy === u.id}>
                    <BadgeCheck className="h-4 w-4" />
                    {busy === u.id ? 'Aprovando…' : 'Aprovar 35%'}
                  </Button>
                  <button
                    onClick={() => recusar(u)}
                    disabled={busy === u.id}
                    className="rounded-md p-2 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                    title="Recusar"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : tab === 'aprovados' ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => removerAcesso(u)}
                  disabled={busy === u.id}
                >
                  <Store className="h-4 w-4" /> Voltar para varejo
                </Button>
              ) : null}
            </Row>
          ))}
        </div>
      )}

      <div className="rounded-xl border bg-white p-4 text-sm">
        <p className="font-medium">Como funciona</p>
        <ol className="mt-2 space-y-1 text-xs text-muted-foreground">
          <li>1. O cliente instala o app e cria a conta (entra como varejo).</li>
          <li>2. Na tela de conta, ele pede acesso de revenda com CNPJ/CPF e empresa.</li>
          <li>3. O pedido aparece aqui em “Pedidos de revenda”.</li>
          <li>
            4. Aprovado, o app passa a mostrar o preço de atacado (35% off) e o pedido entra como
            atacado no funil.
          </li>
        </ol>
        <p className="mt-3 text-xs text-muted-foreground">
          O desconto é calculado no servidor a cada consulta. Bloquear aqui vale na hora, sem
          precisar mexer no app.
        </p>
      </div>
    </div>
  )
}
