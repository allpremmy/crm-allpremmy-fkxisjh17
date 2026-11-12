import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import pb from '@/lib/pocketbase/client'

export type Role = 'admin' | 'vendedor'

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
  return { ...u, role: (u.role as Role) || 'vendedor' }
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
    const r = (auth.record as AuthUser)?.role
    if (!r) {
      // conta antiga sem perfil definido: assume vendedor até o admin ajustar
      try {
        await pb.collection('users').update(auth.record.id, { role: 'vendedor' })
        await pb.collection('users').authRefresh()
      } catch {
        /* a regra pode bloquear; segue com o que veio */
      }
    }
  }, [])

  const signUp = useCallback(async (name: string, email: string, password: string) => {
    await pb.collection('users').create({
      name,
      email: email.trim(),
      password,
      passwordConfirm: password,
      role: 'vendedor',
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
