'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { StackTrail } from '../../../../../../components/StackTrail'
import { WindowPicker } from '../../../../../../components/WindowPicker'
import { useOperationEvents } from '../../../../../../hooks/useOperationEvents'
import { formatDuration, windowLabel } from '../../../../../../lib/format'
import { eventKey, PROJECT_LABEL } from '../../../../../../lib/project'
import type { MetricsWindow } from '../../../../../../lib/types'

export default function SingleEventPage() {
  const params = useParams<{ operationName: string; eventKey: string }>()
  const operationName = decodeURIComponent(String(params.operationName ?? ''))
  const key = String(params.eventKey ?? '')
  const encoded = encodeURIComponent(operationName)
  const [window, setWindow] = useState<MetricsWindow>('5m')
  const { data, loading, error } = useOperationEvents(operationName, window)
  const decodedKey = decodeURIComponent(key)
  const event = data?.events.find(
    (row) => row.timestamp === decodedKey || row.timestamp === key || eventKey(row) === key,
  )
  const label = event
    ? `${formatDuration(event.durationMs)}${event.errorMessage ? ` ${event.errorMessage}` : ''}`
    : 'Event'

  return (
    <>
      <StackTrail
        items={[
          { href: '/apm', label: PROJECT_LABEL },
          { href: `/apm/operations/${encoded}`, label: operationName },
          { href: `/apm/operations/${encoded}/errors`, label: 'Errors' },
          { href: `/apm/operations/${encoded}/events/${key}`, label: label },
        ]}
      />
      <div className="page-toolbar">
        <p className="muted">Single request in the last {windowLabel(window)}</p>
        <WindowPicker value={window} onChange={setWindow} />
      </div>
      {loading && <p className="muted">Loading event...</p>}
      {error && <div className="error-banner">{error}</div>}
      {!loading && !event && (
        <p className="empty">This event is not in the current window. Try a longer window or go back to the operation list.</p>
      )}
      {event && (
        <div className="card">
          <div className="card-title">Request detail</div>
          <dl className="detail-grid">
            <div>
              <dt>Timestamp</dt>
              <dd>{event.timestamp}</dd>
            </div>
            <div>
              <dt>Duration</dt>
              <dd>{formatDuration(event.durationMs)}</dd>
            </div>
            <div>
              <dt>HTTP status</dt>
              <dd>{event.httpStatus}</dd>
            </div>
            <div>
              <dt>GraphQL errors</dt>
              <dd>{event.graphqlErrorCount}</dd>
            </div>
            <div>
              <dt>Network error</dt>
              <dd>{event.networkError ? 'Yes' : 'No'}</dd>
            </div>
            <div>
              <dt>Service</dt>
              <dd>{event.serviceName}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>{event.source ?? 'apollo-client'}</dd>
            </div>
            <div>
              <dt>Message</dt>
              <dd>{event.errorMessage ?? '—'}</dd>
            </div>
          </dl>
        </div>
      )}
    </>
  )
}
