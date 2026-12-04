'use client'

import { useEffect, useState } from 'react'
import type { MetricsWindow, OperationEventsResponse } from '../lib/types'

export function useOperationEvents(operationName: string, window: MetricsWindow) {
  const [data, setData] = useState<OperationEventsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!operationName) return
    let cancelled = false
    async function load() {
      try {
        const response = await fetch(
          `/api/operations/${encodeURIComponent(operationName)}?window=${window}`,
          { cache: 'no-store' },
        )
        const body = await response.json()
        if (cancelled) return
        if (!response.ok) {
          setError(body.error ?? 'Failed to fetch operation events')
          setLoading(false)
          return
        }
        setData(body)
        setError(null)
        setLoading(false)
      } catch (err) {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Failed to fetch operation events')
        setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [operationName, window])

  return { data, loading, error }
}
