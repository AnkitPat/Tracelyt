export const METRICS_WINDOWS = ['5m', '15m', '1h'] as const

export type MetricsWindow = (typeof METRICS_WINDOWS)[number]

export function parseWindow(value: string | undefined): MetricsWindow | null {
  const window = value ?? '5m'
  return (METRICS_WINDOWS as readonly string[]).includes(window) ? (window as MetricsWindow) : null
}

export function windowMinutes(window: MetricsWindow): number {
  if (window === '5m') return 5
  if (window === '15m') return 15
  return 60
}

export function bucketMinutes(window: MetricsWindow): number {
  return window === '1h' ? 5 : 1
}
