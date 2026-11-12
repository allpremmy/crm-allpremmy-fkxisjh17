import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import pb from '@/lib/pocketbase/client'

type AuthUser = { id: string; email: string; name?: string; avatar?: string }

type AuthCtx = {
  user: AuthUser | null
  ready: boolean
  signIn: (email: string, password: string) => Promise<void>
  signUp: (name: string, email: string, password: string) => Promise<void>
  signOut: () => void
}

const Ctx = createContext<AuthCtx>({
  user: null,
  ready: false,
  signIn: async () => {},
  signUp: async () => {},
  signOut: () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(
    (pb.authStore.record as AuthUser | null) ?? null,
  )
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const unsub = pb.authStore.onChange(() => {
      setUser((pb.authStore.record as AuthUser | null) ?? null)
    })
    pb.authStore
      .collection('users')
      .authRefresh()
      .catch(() => {
        if (!pb.authStore.isValid) pb.authStore.clear()
      })
      .finally(() => setReady(true))
    return () => unsub()
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    await pb.collection('users').authWithPassword(email.trim(), password)
  }, [])

  const signUp = useCallback(async (name: string, email: string, password: string) => {
    await pb.collection('users').create({
      name,
      email: email.trim(),
      password,
      passwordConfirm: password,
    })
    await pb.collection('users').authWithPassword(email.trim(), password)
  }, [])

  const signOut = useCallback(() => {
    pb.authStore.clear()
    setUser(null)
  }, [])

  return <Ctx.Provider value={{ user, ready, signIn, signUp, signOut }}>{children}</Ctx.Provider>
}

export function useAuth() {
  return useContext(Ctx)
}
