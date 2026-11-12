import { useState } from 'react'
import { KeyRound, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { useList } from '@/lib/useList'
import { useAuth, type AuthUser, type Role } from '@/lib/auth'
import { monthlyGoalLabel, brl, monthInput, type Goal } from '@/lib/crm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, Field, NativeSelect, PageTitle, Pill, Row } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

const ROLES = [
  { value: 'admin', label: 'Administrador — vê tudo' },
  { value: 'vendedor', label: 'Vendedor — vê só o próprio' },
]

export default function Equipe() {
  const { user, isAdmin } = useAuth()
  const { items, loading, reload } = useList<AuthUser>('users', { sort: 'name' })
  const { items: goals } = useList<Goal>('goals', { sort: '-period' })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'vendedor' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [pwdUser, setPwdUser] = useState<AuthUser | null>(null)
  const [newPwd, setNewPwd] = useState('')
  const [pwdBusy, setPwdBusy] = useState(false)
  const [pwdError, setPwdError] = useState('')
  const [pwdDone, setPwdDone] = useState('')

  function openNew() {
    setForm({ name: '', email: '', password: '', role: 'vendedor' })
    setError('')
    setOpen(true)
  }

  async function create() {
    if (!form.email.trim() || form.password.length < 8) {
      setError('Informe e-mail e uma senha com pelo menos 8 caracteres.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await pb.collection('users').create({
        name: form.name || form.email.split('@')[0],
        email: form.email.trim(),
        password: form.password,
        passwordConfirm: form.password,
        role: form.role,
      })
      setOpen(false)
      await reload()
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function changeRole(u: AuthUser, role: string) {
    try {
      await pb.collection('users').update(u.id, { role })
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  async function resetPassword() {
    if (!pwdUser) return
    if (newPwd.length < 8) {
      setPwdError('A senha provisória precisa ter pelo menos 8 caracteres.')
      return
    }
    setPwdBusy(true)
    setPwdError('')
    try {
      await pb.collection('users').update(pwdUser.id, {
        password: newPwd,
        passwordConfirm: newPwd,
      })
      setPwdDone(`Senha de ${pwdUser.name || pwdUser.email} redefinida.`)
      setNewPwd('')
      setTimeout(() => {
        setPwdUser(null)
        setPwdDone('')
      }, 2500)
    } catch (e) {
      setPwdError(getErrorMessage(e))
    } finally {
      setPwdBusy(false)
    }
  }

  async function remove(u: AuthUser) {
    if (u.id === user?.id) {
      window.alert('Você não pode excluir o próprio acesso.')
      return
    }
    if (!window.confirm(`Excluir o acesso de ${u.name || u.email}?`)) return
    try {
      await pb.collection('users').delete(u.id)
      await reload()
    } catch (e) {
      window.alert(getErrorMessage(e))
    }
  }

  if (!isAdmin) {
    return (
      <div className="space-y-5">
        <PageTitle title="Equipe" subtitle="Acesso restrito ao administrador" />
        <Empty>Somente um administrador pode gerenciar os acessos da equipe.</Empty>
      </div>
    )
  }

  const goalOf = (id: string) =>
    goals.find((g) => g.owner === id && g.period === monthInput()) ??
    goals.find((g) => g.owner === id)

  return (
    <div className="space-y-5">
      <PageTitle
        title="Equipe e permissões"
        subtitle={`${items.length} acessos · administradores veem tudo, vendedores só o próprio`}
        action={{ label: 'Novo acesso', onClick: openNew }}
      />

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : items.length === 0 ? (
        <Empty>Nenhum acesso cadastrado.</Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          {items.map((u) => {
            const g = goalOf(u.id)
            return (
              <Row key={u.id}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{u.name || u.email.split('@')[0]}</p>
                    <Pill
                      label={u.role === 'admin' ? 'Administrador' : 'Vendedor'}
                      className={
                        u.role === 'admin' ? 'bg-slate-900 text-white' : 'bg-sky-50 text-sky-700'
                      }
                    />
                    {u.id === user?.id ? (
                      <span className="text-xs text-muted-foreground">(você)</span>
                    ) : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                </div>
                <div className="hidden w-44 sm:block">
                  {g ? (
                    <span className="text-xs text-muted-foreground">
                      {monthlyGoalLabel(g.period)}: {brl(g.target_amount)}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">Sem meta</span>
                  )}
                </div>
                <div className="w-48">
                  <NativeSelect
                    value={u.role || 'vendedor'}
                    onChange={(v) => changeRole(u, v)}
                    options={ROLES}
                    placeholder="Perfil"
                  />
                </div>
                <button
                  onClick={() => {
                    setPwdUser(u)
                    setNewPwd('')
                    setPwdError('')
                    setPwdDone('')
                  }}
                  className="rounded-md p-2 text-muted-foreground hover:bg-slate-100 hover:text-slate-900"
                  title="Redefinir senha"
                >
                  <KeyRound className="h-4 w-4" />
                </button>
                <button
                  onClick={() => remove(u)}
                  className="rounded-md p-2 text-muted-foreground hover:bg-rose-50 hover:text-rose-600"
                  title="Excluir acesso"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </Row>
            )
          })}
        </div>
      )}

      <div className="rounded-xl border bg-white p-4 text-sm">
        <p className="flex items-center gap-2 font-medium">
          <ShieldCheck className="h-4 w-4" /> O que cada perfil enxerga
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="font-medium">Administrador</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Todos os contatos, negócios, pedidos, pós-venda e metas. Edita catálogo e cadastra a
              equipe.
            </p>
          </div>
          <div className="rounded-lg bg-sky-50 p-3">
            <p className="font-medium">Vendedor</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Só os próprios contatos, negócios, pedidos e a própria meta. Vê o catálogo, mas não
              altera.
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          A senha é definida aqui no cadastro e deve ser trocada pelo próprio titular. Nunca
          compartilhe senha por chat.
        </p>
      </div>

      <Dialog open={!!pwdUser} onOpenChange={(v) => (!v ? setPwdUser(null) : null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Redefinir senha</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {pwdUser?.name || pwdUser?.email} — defina uma senha provisória e peça para a pessoa
            trocar em Minha conta.
          </p>
          <Field label="Senha provisória" hint="Mínimo de 8 caracteres.">
            <Input
              type="text"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder="Ex.: AllPremmy2026"
            />
          </Field>
          {pwdError ? <p className="text-sm text-rose-600">{pwdError}</p> : null}
          {pwdDone ? <p className="text-sm text-emerald-700">{pwdDone}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPwdUser(null)}>
              Fechar
            </Button>
            <Button onClick={resetPassword} disabled={pwdBusy}>
              {pwdBusy ? 'Salvando…' : 'Redefinir'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Novo acesso da equipe</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4">
            <Field label="Nome">
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Nome do vendedor"
              />
            </Field>
            <Field label="E-mail">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="vendedor@allpremmy.com"
              />
            </Field>
            <Field
              label="Senha provisória"
              hint="Mínimo 8 caracteres. O titular troca no primeiro acesso."
            >
              <Input
                type="text"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Ex.: AllPremmy2026"
              />
            </Field>
            <Field label="Perfil">
              <NativeSelect
                value={form.role}
                onChange={(v) => setForm({ ...form, role: v })}
                options={ROLES}
              />
            </Field>
          </div>

          {error ? <p className="text-sm text-rose-600">{error}</p> : null}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={create} disabled={saving}>
              <UserPlus className="h-4 w-4" /> {saving ? 'Criando…' : 'Criar acesso'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
