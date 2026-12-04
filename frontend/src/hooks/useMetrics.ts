'use client'

import { useEffect, useState } from 'react'
import type { MetricsResponse, MetricsWindow } from '../lib/types'

export function useMetrics(window: MetricsWindow, source = '') {
  const [data, setData] = useState<MetricsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const params = new URLSearchParams({ window })
        if (source) params.set('source', source)
        const response = await fetch(`/api/metrics?${params}`, { cache: 'no-store' })
        const body = await response.json()
        if (cancelled) return
        if (!response.ok) {
          setError(body.error ?? 'Failed to fetch metrics from backend')
          setLoading(false)
          return
        }
        setData(body)
        setError(null)
        setLoading(false)
      } catch (err) {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Failed to fetch metrics from backend')
        setLoading(false)
      }
    }
    void load()
    const timer = setInterval(() => {
      void load()
    }, 15000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [window, source])

  return { data, loading, error }
}
