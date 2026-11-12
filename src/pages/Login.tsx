import { useState, type FormEvent } from 'react'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui-kit'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import pb from '@/lib/pocketbase/client'

export default function Login() {
  const { signIn, signUp } = useAuth()
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const [sent, setSent] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setSent('')
    try {
      if (mode === 'forgot') {
        await pb.collection('users').requestPasswordReset(email.trim())
        setSent(
          'Se este e-mail estiver cadastrado, o link para criar uma nova senha chega em instantes.',
        )
      } else if (mode === 'up') await signUp(name || email.split('@')[0], email, password)
      else await signIn(email, password)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border bg-white p-8 shadow-sm">
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
            AllPremmy
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">CRM AllPremmy</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === 'in'
              ? 'Entre com seu e-mail para acessar o funil e os pedidos.'
              : mode === 'up'
                ? 'Crie seu acesso de equipe para começar.'
                : 'Informe seu e-mail para receber o link de redefinição.'}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {mode === 'up' ? (
            <Field label="Nome">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Seu nome"
              />
            </Field>
          ) : null}
          <Field label="E-mail">
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="voce@allpremmy.com"
            />
          </Field>
          {mode === 'forgot' ? null : (
            <Field label="Senha" hint={mode === 'up' ? 'Mínimo de 8 caracteres.' : undefined}>
              <Input
                type="password"
                required
                minLength={mode === 'up' ? 8 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>
          )}

          {error ? (
            <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
          ) : null}
          {sent ? (
            <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{sent}</p>
          ) : null}

          <Button type="submit" className="w-full" disabled={busy}>
            {busy
              ? 'Aguarde…'
              : mode === 'in'
                ? 'Entrar'
                : mode === 'up'
                  ? 'Criar acesso'
                  : 'Enviar link'}
          </Button>
        </form>

        <div className="mt-4 space-y-2 text-center text-sm">
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'in' ? 'up' : 'in')
              setError('')
              setSent('')
            }}
            className="w-full text-muted-foreground hover:text-foreground"
          >
            {mode === 'in' ? 'Não tem acesso? Criar um usuário' : 'Já tem acesso? Entrar'}
          </button>
          {mode === 'in' ? (
            <button
              type="button"
              onClick={() => {
                setMode('forgot')
                setError('')
              }}
              className="w-full text-muted-foreground hover:text-foreground"
            >
              Esqueci minha senha
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
