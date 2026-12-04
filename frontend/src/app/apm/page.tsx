'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { MetricCard } from '../../components/MetricCard'
import { Sparkline } from '../../components/Sparkline'
import { StackTrail } from '../../components/StackTrail'
import { WindowPicker } from '../../components/WindowPicker'
import { formatDuration, formatPercent, formatRpm, windowLabel } from '../../lib/format'
import { PROJECT_LABEL } from '../../lib/project'
import { useMetrics } from '../../hooks/useMetrics'
import type { MetricsWindow, ServicesResponse } from '../../lib/types'

export default function ApmPage() {
  const [window, setWindow] = useState<MetricsWindow>('5m')
  const [source, setSource] = useState('')
  const [tab, setTab] = useState<'operations' | 'services'>('operations')
  const { data, loading, error } = useMetrics(window, source)
  const [services, setServices] = useState<ServicesResponse | null>(null)
  const [servicesLoading, setServicesLoading] = useState(false)

  useEffect(() => {
    if (tab !== 'services') return
    let cancelled = false
    setServicesLoading(true)
    async function load() {
      const response = await fetch(`/api/services?window=${window}`, { cache: 'no-store' })
      const body = await response.json()
      if (cancelled) return
      if (response.ok) setServices(body)
      setServicesLoading(false)
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [tab, window])

  return (
    <>
      <StackTrail items={[{ href: '/apm', label: PROJECT_LABEL }]} />
      <div className="page-toolbar">
        <p className="muted">Project APM for the last {windowLabel(window)}</p>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
          <select className="source-select" value={source} onChange={(event) => setSource(event.target.value)}>
            <option value="">All sources</option>
            <option value="apollo-client">Apollo client</option>
            <option value="http-server">HTTP server</option>
          </select>
          <WindowPicker value={window} onChange={setWindow} />
        </div>
      </div>
      {loading && <p className="muted">Loading APM metrics...</p>}
      {error && <div className="error-banner">{error}</div>}
      {data && (
        <>
          <section className="metric-grid">
            <MetricCard label="Requests" value={data.summary.requestCount.toLocaleString()} />
            <MetricCard label="Throughput" value={formatRpm(data.summary.requestsPerMinute)} />
            <MetricCard label="P95" value={formatDuration(data.summary.p95Ms)} />
            <MetricCard label="Error rate" value={formatPercent(data.summary.errorRate)} />
          </section>
          <Sparkline series={data.series ?? []} />
          <div className="card">
            <div className="tabs">
              <button type="button" className={`tab${tab === 'operations' ? ' active' : ''}`} onClick={() => setTab('operations')}>
                Operations
              </button>
              <button type="button" className={`tab${tab === 'services' ? ' active' : ''}`} onClick={() => setTab('services')}>
                Services
              </button>
            </div>
            {tab === 'operations' && (
              data.operations.length === 0 ? (
                <p className="empty">
                  No API events in the last {windowLabel(window)}. Run <code>pnpm --filter @tracelyt/sdk sample</code> after seed.
                </p>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Operation</th>
                      <th>Requests</th>
                      <th>Average</th>
                      <th>P50</th>
                      <th>P95</th>
                      <th>P99</th>
                      <th>Error rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.operations.map((operation) => (
                      <tr key={operation.operationName}>
                        <td>
                          <Link href={`/apm/operations/${encodeURIComponent(operation.operationName)}`}>
                            {operation.operationName}
                          </Link>
                        </td>
                        <td className="mono">{operation.requestCount.toLocaleString()}</td>
                        <td className="mono">{formatDuration(operation.avgMs)}</td>
                        <td className="mono">{formatDuration(operation.p50Ms)}</td>
                        <td className="mono">{formatDuration(operation.p95Ms)}</td>
                        <td className="mono">{formatDuration(operation.p99Ms)}</td>
                        <td className="mono">{formatPercent(operation.errorRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}
            {tab === 'services' && (
              servicesLoading || !services ? (
                <p className="empty">Loading services...</p>
              ) : services.services.length === 0 ? (
                <p className="empty">No services in the last {windowLabel(window)}.</p>
              ) : (
                <div className="service-grid">
                  {services.services.map((service) => (
                    <div key={service.serviceName} className="card" style={{ marginBottom: 0, boxShadow: 'none' }}>
                      <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>{service.serviceName}</h2>
                      <p className="muted" style={{ margin: 0 }}>
                        {service.requestCount.toLocaleString()} requests · {formatRpm(service.requestsPerMinute)} · P95 {formatDuration(service.p95Ms)} · {formatPercent(service.errorRate)} errors
                      </p>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        </>
      )}
    </>
  )
}
