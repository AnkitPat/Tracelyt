export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 1000) return `${Math.round(ms || 0)} ms`
  return `${(ms / 1000).toFixed(1)} s`
}

export function formatPercent(rate: number): string {
  return `${((rate || 0) * 100).toFixed(1)}%`
}

export function formatRpm(value: number): string {
  if (!Number.isFinite(value)) return '0 / min'
  return `${value.toFixed(1)} / min`
}

export function windowLabel(window: string): string {
  if (window === '15m') return '15 minutes'
  if (window === '1h') return '1 hour'
  return '5 minutes'
}
