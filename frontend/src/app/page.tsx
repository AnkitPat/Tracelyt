'use client'

import { useState } from 'react'
import Link from 'next/link'
import { MetricCard } from '../components/MetricCard'
import { Sparkline } from '../components/Sparkline'
import { WindowPicker } from '../components/WindowPicker'
import { formatDuration, formatPercent, formatRpm, windowLabel } from '../lib/format'
import { detectIncident } from '../lib/incident'
import { useMetrics } from '../hooks/useMetrics'
import type { MetricsWindow } from '../lib/types'

export default function DashboardPage() {
  const [window, setWindow] = useState<MetricsWindow>('5m')
  const { data, loading, error } = useMetrics(window)
  const incident = data ? detectIncident(data.operations) : null

  return (
    <>
      <div className="page-toolbar">
        <p className="muted">API health for the last {windowLabel(window)}</p>
        <WindowPicker value={window} onChange={setWindow} />
      </div>
      {loading && <p className="muted">Loading API metrics from the Fastify backend...</p>}
      {error && (
        <div className="error-banner">
          <strong>Connection error:</strong> {error}. Ensure the Fastify backend is running on port 4000.
          If the key is missing, run <code>pnpm seed</code>.
        </div>
      )}
      {incident && (
        <div className="incident">
          <strong>Incident detected</strong>
          <p style={{ margin: '0.35rem 0 0' }}>
            {incident.operationName} has elevated latency and errors (P95 {formatDuration(incident.p95Ms)}, error rate {formatPercent(incident.errorRate)}).
            {' '}<Link href={`/apm/operations/${encodeURIComponent(incident.operationName)}`}>Inspect in APM</Link>
          </p>
        </div>
      )}
      {data && (
        <>
          <section className="metric-grid">
            <MetricCard label="GraphQL requests" value={data.summary.requestCount.toLocaleString()} />
            <MetricCard label="Throughput" value={formatRpm(data.summary.requestsPerMinute)} />
            <MetricCard label="Average" value={formatDuration(data.summary.avgMs)} />
            <MetricCard label="P50" value={formatDuration(data.summary.p50Ms)} />
            <MetricCard label="P95" value={formatDuration(data.summary.p95Ms)} />
            <MetricCard label="P99" value={formatDuration(data.summary.p99Ms)} />
            <MetricCard label="Error rate" value={formatPercent(data.summary.errorRate)} />
          </section>
          <Sparkline series={data.series ?? []} />
          <div className="card">
            <div className="card-title">Slowest operations</div>
            {data.operations.length === 0 ? (
              <p className="empty">
                No API events in the last {windowLabel(window)}. Run <code>pnpm --filter @tracelyt/sdk sample</code> after seed.
              </p>
            ) : (
              <ol style={{ margin: 0, paddingLeft: '1.2rem' }}>
                {data.operations.slice(0, 7).map((operation) => (
                  <li key={operation.operationName} style={{ marginBottom: '0.55rem' }}>
                    <Link href={`/apm/operations/${encodeURIComponent(operation.operationName)}`}>
                      {operation.operationName}
                    </Link>
                    <span className="muted"> · P95 {formatDuration(operation.p95Ms)} · {formatPercent(operation.errorRate)} errors</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </>
  )
}
