import type { SeriesPoint } from '../lib/types'

export function Sparkline({ series }: { series: SeriesPoint[] }) {
  const max = Math.max(1, ...series.map((point) => point.p95Ms))
  return (
    <div className="card">
      <div className="card-title">P95 over the window</div>
      <div className="sparkline">
        {series.map((point) => (
          <div
            key={point.timestamp}
            className={`sparkline-bar${point.errorRate > 0 ? ' error' : ''}${point.requestCount === 0 ? ' empty' : ''}`}
            title={`${point.timestamp}: ${Math.round(point.p95Ms)} ms`}
            style={{ height: `${Math.max(4, (point.p95Ms / max) * 100)}%` }}
          />
        ))}
      </div>
    </div>
  )
}
