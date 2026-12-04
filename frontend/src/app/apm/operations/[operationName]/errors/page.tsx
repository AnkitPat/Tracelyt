'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { StackTrail } from '../../../../../components/StackTrail'
import { WindowPicker } from '../../../../../components/WindowPicker'
import { useOperationEvents } from '../../../../../hooks/useOperationEvents'
import { formatDuration, windowLabel } from '../../../../../lib/format'
import { eventKey, isErrorEvent, PROJECT_LABEL } from '../../../../../lib/project'
import type { MetricsWindow } from '../../../../../lib/types'

export default function OperationErrorsPage() {
  const params = useParams<{ operationName: string }>()
  const operationName = decodeURIComponent(String(params.operationName ?? ''))
  const encoded = encodeURIComponent(operationName)
  const [window, setWindow] = useState<MetricsWindow>('5m')
  const { data, loading, error } = useOperationEvents(operationName, window)
  const errors = data?.events.filter(isErrorEvent) ?? []

  return (
    <>
      <StackTrail
        items={[
          { href: '/apm', label: PROJECT_LABEL },
          { href: `/apm/operations/${encoded}`, label: operationName },
          { href: `/apm/operations/${encoded}/errors`, label: 'Errors' },
        ]}
      />
      <div className="page-toolbar">
        <p className="muted">Failed calls in the last {windowLabel(window)}</p>
        <WindowPicker value={window} onChange={setWindow} />
      </div>
      {loading && <p className="muted">Loading errors...</p>}
      {error && <div className="error-banner">{error}</div>}
      <div className="card">
        <div className="card-title">Errors</div>
        {errors.length === 0 ? (
          <p className="empty">No errors for this operation in the last {windowLabel(window)}.</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Duration</th>
                <th>HTTP</th>
                <th>GQL errors</th>
                <th>Message</th>
              </tr>
            </thead>
            <tbody>
              {errors.map((event, index) => (
                <tr key={`${event.timestamp}-${index}`}>
                  <td className="mono">
                    <Link href={`/apm/operations/${encoded}/events/${eventKey(event)}`}>
                      {event.timestamp}
                    </Link>
                  </td>
                  <td className="mono">{formatDuration(event.durationMs)}</td>
                  <td className="mono">{event.httpStatus}</td>
                  <td className="mono">{event.graphqlErrorCount}</td>
                  <td>{event.errorMessage ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}
