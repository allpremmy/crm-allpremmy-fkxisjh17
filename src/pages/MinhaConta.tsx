import { useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, PageTitle, Pill } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

/** Tela do próprio usuário: dados do acesso e troca de senha. */
export default function MinhaConta() {
  const { user, isAdmin } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setDone('')
    if (next.length < 8) {
      setError('A nova senha precisa ter pelo menos 8 caracteres.')
      return
    }
    if (next !== confirm) {
      setError('A confirmação não é igual à nova senha.')
      return
    }
    setBusy(true)
    try {
      // confirma a senha atual antes de trocar
      await pb.collection('users').authWithPassword(user?.email || '', current)
      await pb.collection('users').update(user!.id, {
        oldPassword: current,
        password: next,
        passwordConfirm: next,
      })
      setDone('Senha alterada com sucesso.')
      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (err) {
      const msg = getErrorMessage(err)
      setError(
        msg.toLowerCase().includes('password') || msg.toLowerCase().includes('credentials')
          ? 'A senha atual não confere.'
          : msg,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-2xl space-y-5">
      <PageTitle title="Minha conta" subtitle="Seus dados de acesso ao CRM" />

      <div className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{user?.name || 'Sem nome'}</p>
          <Pill
            label={isAdmin ? 'Administrador' : 'Vendedor'}
            className={isAdmin ? 'bg-slate-900 text-white' : 'bg-sky-50 text-sky-700'}
          />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{user?.email}</p>
      </div>

      <form onSubmit={changePassword} className="space-y-4 rounded-xl border bg-white p-5">
        <div>
          <h2 className="font-medium">Trocar senha</h2>
          <p className="text-xs text-muted-foreground">
            Use esta opção sempre que precisar. A senha é sua — ninguém da equipe consegue vê-la.
          </p>
        </div>

        <Field label="Senha atual">
          <Input
            type="password"
            required
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            placeholder="••••••••"
          />
        </Field>
        <Field label="Nova senha" hint="Mínimo de 8 caracteres.">
          <Input
            type="password"
            required
            minLength={8}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            placeholder="••••••••"
          />
        </Field>
        <Field label="Repita a nova senha">
          <Input
            type="password"
            required
            minLength={8}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="••••••••"
          />
        </Field>

        {error ? (
          <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
        ) : null}
        {done ? (
          <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{done}</p>
        ) : null}

        <Button type="submit" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar nova senha'}
        </Button>
      </form>
    </div>
  )
}
