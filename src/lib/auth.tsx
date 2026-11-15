import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import pb from '@/lib/pocketbase/client'

// TRÊS papéis (corrigido 15/11/2026):
//   cliente  -> compra no app. NÃO entra no CRM.
//   vendedor -> funcionário. Trabalha no CRM (atende, vê a própria comissão).
//   admin    -> dono/gestão. Vê tudo e configura.
export type Role = 'cliente' | 'vendedor' | 'admin'

export type AuthUser = {
  id: string
  email: string
  name?: string
  avatar?: string
  role?: Role
}

type AuthCtx = {
  user: AuthUser | null
  ready: boolean
  isAdmin: boolean
  signIn: (email: string, password: string) => Promise<void>
  signUp: (name: string, email: string, password: string) => Promise<void>
  signOut: () => void
}

const Ctx = createContext<AuthCtx>({
  user: null,
  ready: false,
  isAdmin: false,
  signIn: async () => {},
  signUp: async () => {},
  signOut: () => {},
})

function currentUser(): AuthUser | null {
  const store = pb.authStore as unknown as { record?: AuthUser; model?: AuthUser }
  const u = store.record ?? store.model ?? null
  if (!u) return null
  // padrão CLIENTE: conta sem perfil definido não entra no CRM. Antes o padrão
  // era 'vendedor', o que dava acesso ao CRM para quem só se cadastrou no app.
  return { ...u, role: (u.role as Role) || 'cliente' }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(currentUser())
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const unsub = pb.authStore.onChange(() => {
      setUser(currentUser())
    })
    pb.collection('users')
      .authRefresh()
      .catch(() => {
        if (!pb.authStore.isValid) pb.authStore.clear()
        setUser(null)
      })
      .finally(() => setReady(true))
    return () => unsub()
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const auth = await pb.collection('users').authWithPassword(email.trim(), password)
    // NÃO promover ninguém automaticamente: quem entrar sem `role` continua
    // cliente e o guard abaixo barra o acesso ao CRM. Promover é ato do admin.
  }, [])

  const signUp = useCallback(async (name: string, email: string, password: string) => {
    await pb.collection('users').create({
      name,
      email: email.trim(),
      password,
      passwordConfirm: password,
      // quem se cadastra pela tela pública é CLIENTE. Para ser vendedor, o
      // administrador cria/promove em Equipe.
      role: 'cliente',
    })
    await pb.collection('users').authWithPassword(email.trim(), password)
  }, [])

  const signOut = useCallback(() => {
    pb.authStore.clear()
    setUser(null)
  }, [])

  return (
    <Ctx.Provider value={{ user, ready, isAdmin: user?.role === 'admin', signIn, signUp, signOut }}>
      {children}
    </Ctx.Provider>
  )
}

export function useAuth() {
  return useContext(Ctx)
}
