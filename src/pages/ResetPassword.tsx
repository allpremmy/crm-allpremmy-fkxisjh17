import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'

/** /reset-password?token=... — primeiro acesso e "esqueci minha senha" chegam aqui. */
export default function ResetPassword() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const token = params.get('token') || ''
  const [checking, setChecking] = useState(true)
  const [valid, setValid] = useState(false)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!token) {
      setChecking(false)
      return
    }
    // um pedido com senha vazia valida o token sem alterar nada: 400 = token inválido
    fetch(`${import.meta.env.VITE_POCKETBASE_URL}/api/collections/users/confirm-password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password: '', passwordConfirm: '' }),
    })
      .then((res) => res.json().then((body) => ({ ok: res.ok, body })))
      .then(({ ok, body }) => {
        const invalidToken = JSON.stringify(body || {})
          .toLowerCase()
          .includes('token')
        setValid(ok || !invalidToken)
      })
      .catch(() => setValid(true))
      .finally(() => setChecking(false))
  }, [token])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 8) {
      setError('A senha precisa ter pelo menos 8 caracteres.')
      return
    }
    if (password !== confirm) {
      setError('As duas senhas não são iguais.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await pb.collection('users').confirmPasswordReset(token, password, confirm)
      setDone(true)
      setTimeout(() => navigate('/login'), 1800)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">AllPremmy</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Definir nova senha</h1>

        {done ? (
          <p className="mt-4 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            Senha alterada. Redirecionando para o login…
          </p>
        ) : !token || (!checking && !valid) ? (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              Este link expirou ou já foi usado. Peça um novo na tela de login em "Esqueci minha
              senha".
            </p>
            <Link
              to="/login"
              className="mt-6 inline-block text-sm font-medium text-slate-900 hover:underline"
            >
              Voltar para o login
            </Link>
          </>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              Crie uma senha nova com pelo menos 8 caracteres.
            </p>
            <Field label="Nova senha">
              <Input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>
            <Field label="Repita a senha">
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
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? 'Salvando…' : 'Salvar nova senha'}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
