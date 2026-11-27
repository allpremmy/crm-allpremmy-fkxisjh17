import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'

/** /confirm-email-change?token=... — confirma a troca de e-mail do usuário. */
export default function ConfirmEmailChange() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!token) {
      setState('error')
      setMessage('O link não trouxe o código de confirmação.')
      return
    }
    pb.collection('users')
      .confirmEmailChange(token, '')
      .then(() => setState('ok'))
      .catch((err) => {
        setState('error')
        setMessage(err instanceof Error ? err.message : 'Não foi possível confirmar a troca.')
      })
  }, [token])

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">AllPremmy</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          {state === 'loading'
            ? 'Confirmando…'
            : state === 'ok'
              ? 'Novo e-mail confirmado'
              : 'Link inválido'}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {state === 'loading'
            ? 'Aguarde um instante.'
            : state === 'ok'
              ? 'O e-mail da sua conta foi atualizado.'
              : message || 'Este link expirou ou já foi usado.'}
        </p>
        <Link
          to="/login"
          className="mt-6 inline-block text-sm font-medium text-slate-900 hover:underline"
        >
          Ir para o login
        </Link>
      </div>
    </div>
  )
}
