'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { MetricCard } from '../../../../components/MetricCard'
import { StackTrail } from '../../../../components/StackTrail'
import { WindowPicker } from '../../../../components/WindowPicker'
import { useOperationEvents } from '../../../../hooks/useOperationEvents'
import { formatDuration, formatPercent, windowLabel } from '../../../../lib/format'
import { eventKey, isErrorEvent, PROJECT_LABEL } from '../../../../lib/project'
import type { MetricsWindow } from '../../../../lib/types'

export default function OperationPage() {
  const params = useParams<{ operationName: string }>()
  const operationName = decodeURIComponent(String(params.operationName ?? ''))
  const [window, setWindow] = useState<MetricsWindow>('5m')
  const { data, loading, error } = useOperationEvents(operationName, window)
  const encoded = encodeURIComponent(operationName)
  const errorCount = data?.events.filter(isErrorEvent).length ?? 0

  return (
    <>
      <StackTrail
        items={[
          { href: '/apm', label: PROJECT_LABEL },
          { href: `/apm/operations/${encoded}`, label: operationName },
        ]}
      />
      <div className="page-toolbar">
        <p className="muted">Slowest calls in the last {windowLabel(window)}</p>
        <WindowPicker value={window} onChange={setWindow} />
      </div>
      {loading && <p className="muted">Loading operation events...</p>}
      {error && <div className="error-banner">{error}</div>}
      {data && (
        <>
          <section className="metric-grid">
            <MetricCard label="Requests" value={data.summary.requestCount.toLocaleString()} />
            <MetricCard label="P95" value={formatDuration(data.summary.p95Ms)} />
            <MetricCard label="Error rate" value={formatPercent(data.summary.errorRate)} />
          </section>
          <p style={{ margin: '0 0 1rem' }}>
            <Link href={`/apm/operations/${encoded}/errors`}>View errors ({errorCount})</Link>
          </p>
          <div className="card">
            <div className="card-title">Slowest events</div>
            {data.events.length === 0 ? (
              <p className="empty">No events for this operation in the last {windowLabel(window)}.</p>
            ) : (
              <EventTable operationName={operationName} events={data.events} />
            )}
          </div>
        </>
      )}
    </>
  )
}

function EventTable({
  operationName,
  events,
}: {
  operationName: string
  events: import('../../../../lib/types').OperationEventRow[]
}) {
  const encoded = encodeURIComponent(operationName)
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>Time</th>
          <th>Duration</th>
          <th>HTTP</th>
          <th>GQL errors</th>
          <th>Service</th>
          <th>Message</th>
        </tr>
      </thead>
      <tbody>
        {events.map((event, index) => (
          <tr key={`${event.timestamp}-${index}`}>
            <td className="mono">
              <Link href={`/apm/operations/${encoded}/events/${eventKey(event)}`}>
                {event.timestamp}
              </Link>
            </td>
            <td className="mono">{formatDuration(event.durationMs)}</td>
            <td className="mono">{event.httpStatus}</td>
            <td className="mono">{event.graphqlErrorCount}</td>
            <td>{event.serviceName}</td>
            <td>{event.errorMessage ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
