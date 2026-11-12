import { useCallback, useEffect, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'

type Options = {
  sort?: string
  filter?: string
  expand?: string
  skip?: boolean
}

/** Lista completa de uma coleção, com recarga sob demanda e atualização em tempo real. */
export function useList<T = any>(collection: string, opts: Options = {}) {
  const { sort, filter, expand, skip } = opts
  const [items, setItems] = useState<T[]>([])
  const [loading, setLoading] = useState(!skip)
  const [error, setError] = useState('')
  const topic = useRef(`crm-${collection}-${Math.random().toString(36).slice(2, 8)}`)

  const reload = useCallback(async () => {
    if (skip) return
    try {
      const list = await pb.collection(collection).getFullList({ sort, filter, expand })
      setItems(list as T[])
      setError('')
    } catch (e: any) {
      setError(e?.message || 'Não foi possível carregar os dados.')
    } finally {
      setLoading(false)
    }
  }, [collection, sort, filter, expand, skip])

  useEffect(() => {
    reload()
  }, [reload])

  useEffect(() => {
    if (skip) return
    const t = topic.current
    pb.collection(collection)
      .subscribe(t, () => {
        reload()
      })
      .catch(() => {})
    return () => {
      pb.collection(collection)
        .unsubscribe(t)
        .catch(() => {})
    }
  }, [collection, reload, skip])

  return { items, loading, error, reload }
}
