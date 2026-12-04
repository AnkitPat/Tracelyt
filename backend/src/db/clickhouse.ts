import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { createClient, type ClickHouseClient } from '@clickhouse/client'
import type { ApiEvent, EventSource } from '@tracelyt/sdk'
import type {
  MetricsQuery,
  MetricsResponse,
  OperationEventRow,
  OperationEventsResponse,
  OperationMetrics,
  ProjectScope,
  SeriesPoint,
  ServiceMetrics,
  ServicesResponse,
  StoredApiEvent,
} from '../types'
import { bucketMinutes, windowMinutes, type MetricsWindow } from '../windows'

const ERROR_CONDITION = 'network_error = 1 OR graphql_error_count > 0 OR http_status >= 400'

export function toClickHouseTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid timestamp: ${iso}`)
  }
  const pad = (value: number, width = 2) => String(value).padStart(width, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}.${pad(date.getUTCMilliseconds(), 3)}`
}

export class ApiEventStore {
  private client: ClickHouseClient
  private closed = false
  private readonly url: string
  private readonly username: string
  private readonly password: string
  private readonly database: string

  constructor() {
    this.url = process.env.CLICKHOUSE_URL || 'http://localhost:8123'
    this.username = process.env.CLICKHOUSE_USER || 'default'
    this.password = process.env.CLICKHOUSE_PASSWORD ?? 'tracelyt'
    this.database = process.env.CLICKHOUSE_DATABASE || 'tracelyt'
    if (!/^[A-Za-z0-9_]+$/.test(this.database)) {
      throw new Error('CLICKHOUSE_DATABASE must contain only letters, numbers, and underscores')
    }
    this.client = this.create(this.database)
  }

  private create(database: string): ClickHouseClient {
    return createClient({
      url: this.url,
      username: this.username,
      password: this.password,
      database,
      clickhouse_settings: {
        async_insert: 0,
        wait_for_async_insert: 1,
      },
    })
  }

  async ensureSchema(): Promise<void> {
    const admin = this.create('default')
    try {
      await admin.command({ query: `CREATE DATABASE IF NOT EXISTS ${this.database}` })
    } finally {
      await admin.close()
    }
    const directory = path.join(process.cwd(), 'migrations', 'clickhouse')
    const files = readdirSync(directory).filter((file) => file.endsWith('.sql')).sort()
    for (const file of files) {
      const sql = readFileSync(path.join(directory, file), 'utf8').trim()
      if (!sql) continue
      await this.client.command({ query: sql })
    }
  }

  async insertEvents(events: StoredApiEvent[]): Promise<void> {
    if (events.length === 0) return
    await this.client.insert({
      table: 'api_events',
      format: 'JSONEachRow',
      values: events.map((event) => ({
        organization_id: event.organizationId,
        project_id: event.projectId,
        timestamp: toClickHouseTimestamp(event.timestamp),
        service_name: event.serviceName,
        operation_name: event.operationName,
        operation_type: event.operationType,
        duration_ms: event.durationMs,
        http_status: event.httpStatus,
        graphql_error_count: event.graphqlErrorCount,
        network_error: event.networkError ? 1 : 0,
        error_message: event.errorMessage ?? '',
        trace_id: event.traceId ?? '',
        span_id: event.spanId ?? '',
        source: event.source ?? 'apollo-client',
        response_bytes: event.responseBytes ?? 0,
      })),
    })
  }

  async listEvents(projectId: string): Promise<StoredApiEvent[]> {
    const result = await this.client.query({
      query: `
        SELECT
          organization_id,
          project_id,
          toString(timestamp) AS timestamp,
          service_name,
          operation_name,
          operation_type,
          duration_ms,
          http_status,
          graphql_error_count,
          network_error,
          error_message,
          trace_id,
          span_id,
          source,
          response_bytes
        FROM api_events
        WHERE project_id = {projectId:String}
        ORDER BY timestamp, operation_name
      `,
      query_params: { projectId },
      format: 'JSONEachRow',
    })
    const rows = await result.json<Record<string, unknown>>()
    return rows.map(mapEvent)
  }

  async queryMetrics(scope: ProjectScope, query: MetricsQuery = { window: '5m' }): Promise<MetricsResponse> {
    const params = queryParams(scope, query)
    const where = eventWhere(query)
    const [summaryResult, operationsResult, seriesResult] = await Promise.all([
      this.client.query({
        query: `
          SELECT
            count() AS request_count,
            if(count() = 0, 0, avg(duration_ms)) AS avg_ms,
            if(count() = 0, 0, quantileExact(0.5)(duration_ms)) AS p50_ms,
            if(count() = 0, 0, quantileExact(0.95)(duration_ms)) AS p95_ms,
            if(count() = 0, 0, quantileExact(0.99)(duration_ms)) AS p99_ms,
            if(count() = 0, 0, countIf(${ERROR_CONDITION}) / toFloat64(count())) AS error_rate
          FROM api_events
          WHERE ${where}
        `,
        query_params: params,
        format: 'JSONEachRow',
      }),
      this.client.query({
        query: `
          SELECT
            operation_name,
            count() AS request_count,
            avg(duration_ms) AS avg_ms,
            quantileExact(0.5)(duration_ms) AS p50_ms,
            quantileExact(0.95)(duration_ms) AS p95_ms,
            quantileExact(0.99)(duration_ms) AS p99_ms,
            countIf(${ERROR_CONDITION}) / toFloat64(count()) AS error_rate
          FROM api_events
          WHERE ${where}
          GROUP BY operation_name
          ORDER BY p95_ms DESC, operation_name ASC
        `,
        query_params: params,
        format: 'JSONEachRow',
      }),
      this.client.query({
        query: `
          SELECT
            toUnixTimestamp(toStartOfInterval(timestamp, INTERVAL {bucketMinutes:UInt32} MINUTE)) AS bucket_unix,
            count() AS request_count,
            quantileExact(0.95)(duration_ms) AS p95_ms,
            countIf(${ERROR_CONDITION}) / toFloat64(count()) AS error_rate
          FROM api_events
          WHERE ${where}
          GROUP BY bucket_unix
          ORDER BY bucket_unix
        `,
        query_params: params,
        format: 'JSONEachRow',
      }),
    ])

    const summaryRows = await summaryResult.json<Record<string, unknown>>()
    const operationRows = await operationsResult.json<Record<string, unknown>>()
    const seriesRows = await seriesResult.json<Record<string, unknown>>()
    const summary = summaryRows[0] ?? {}
    const requestCount = numberValue(summary.request_count)
    const minutes = windowMinutes(query.window)

    return {
      projectId: scope.projectId,
      window: query.window,
      summary: {
        requestCount,
        requestsPerMinute: minutes === 0 ? 0 : requestCount / minutes,
        avgMs: numberValue(summary.avg_ms),
        p50Ms: numberValue(summary.p50_ms),
        p95Ms: numberValue(summary.p95_ms),
        p99Ms: numberValue(summary.p99_ms),
        errorRate: numberValue(summary.error_rate),
      },
      operations: operationRows.map(mapOperation),
      series: fillSeries(query.window, seriesRows),
    }
  }

  async queryOperationEvents(
    scope: ProjectScope,
    operationName: string,
    query: MetricsQuery = { window: '5m' },
  ): Promise<OperationEventsResponse> {
    const params = { ...queryParams(scope, query), operationName }
    const where = `${eventWhere(query)} AND api_events.operation_name = {operationName:String}`
    const [summaryResult, eventsResult] = await Promise.all([
      this.client.query({
        query: `
          SELECT
            any(operation_name) AS operation_name,
            count() AS request_count,
            if(count() = 0, 0, avg(duration_ms)) AS avg_ms,
            if(count() = 0, 0, quantileExact(0.5)(duration_ms)) AS p50_ms,
            if(count() = 0, 0, quantileExact(0.95)(duration_ms)) AS p95_ms,
            if(count() = 0, 0, quantileExact(0.99)(duration_ms)) AS p99_ms,
            if(count() = 0, 0, countIf(${ERROR_CONDITION}) / toFloat64(count())) AS error_rate
          FROM api_events
          WHERE ${where}
        `,
        query_params: params,
        format: 'JSONEachRow',
      }),
      this.client.query({
        query: `
          SELECT
            toString(timestamp) AS event_timestamp,
            service_name,
            duration_ms,
            http_status,
            graphql_error_count,
            network_error,
            error_message,
            source
          FROM api_events
          WHERE ${where}
          ORDER BY duration_ms DESC, timestamp DESC
          LIMIT 50
        `,
        query_params: params,
        format: 'JSONEachRow',
      }),
    ])
    const summaryRows = await summaryResult.json<Record<string, unknown>>()
    const eventRows = await eventsResult.json<Record<string, unknown>>()
    return {
      projectId: scope.projectId,
      operationName,
      window: query.window,
      summary: { ...mapOperation(summaryRows[0] ?? {}), operationName },
      events: eventRows.map(mapOperationEvent),
    }
  }

  async queryServices(scope: ProjectScope, query: MetricsQuery = { window: '5m' }): Promise<ServicesResponse> {
    const params = queryParams(scope, query)
    const minutes = windowMinutes(query.window)
    const result = await this.client.query({
      query: `
        SELECT
          service_name,
          count() AS request_count,
          quantileExact(0.95)(duration_ms) AS p95_ms,
          countIf(${ERROR_CONDITION}) / toFloat64(count()) AS error_rate
        FROM api_events
        WHERE ${eventWhere(query)}
        GROUP BY service_name
        ORDER BY p95_ms DESC, service_name ASC
      `,
      query_params: params,
      format: 'JSONEachRow',
    })
    const rows = await result.json<Record<string, unknown>>()
    const services: ServiceMetrics[] = rows.map((row) => {
      const requestCount = numberValue(row.request_count)
      return {
        serviceName: String(row.service_name),
        requestCount,
        requestsPerMinute: minutes === 0 ? 0 : requestCount / minutes,
        p95Ms: numberValue(row.p95_ms),
        errorRate: numberValue(row.error_rate),
      }
    })
    return { projectId: scope.projectId, window: query.window, services }
  }

  async countEventsThisMonth(): Promise<number> {
    const result = await this.client.query({
      query: `
        SELECT count() AS request_count
        FROM api_events
        WHERE timestamp >= toStartOfMonth(now64(3))
      `,
      format: 'JSONEachRow',
    })
    const rows = await result.json<Record<string, unknown>>()
    return numberValue(rows[0]?.request_count)
  }

  async applyRetention(days: number): Promise<void> {
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new Error('retention days must be an integer from 1 to 365')
    }
    await this.client.command({
      query: `ALTER TABLE api_events MODIFY TTL toDateTime(timestamp) + INTERVAL ${days} DAY`,
    })
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.client.close()
  }
}

function queryParams(scope: ProjectScope, query: MetricsQuery) {
  const params: Record<string, string | number> = {
    organizationId: scope.organizationId,
    projectId: scope.projectId,
    windowMinutes: windowMinutes(query.window),
    bucketMinutes: bucketMinutes(query.window),
  }
  if (query.serviceName) params.serviceName = query.serviceName
  if (query.source) params.source = query.source
  return params
}

function eventWhere(query: MetricsQuery): string {
  let sql = `
    api_events.organization_id = {organizationId:String}
    AND api_events.project_id = {projectId:String}
    AND api_events.timestamp >= now64(3) - INTERVAL {windowMinutes:UInt32} MINUTE
  `
  if (query.serviceName) sql += ' AND api_events.service_name = {serviceName:String}'
  if (query.source) sql += ' AND api_events.source = {source:String}'
  return sql
}

function fillSeries(window: MetricsWindow, rows: Record<string, unknown>[]): SeriesPoint[] {
  const size = bucketMinutes(window)
  const bucketMs = size * 60_000
  const count = windowMinutes(window) / size
  const end = Math.floor(Date.now() / bucketMs) * bucketMs
  const byUnix = new Map<number, SeriesPoint>()
  for (const row of rows) {
    const unix = numberValue(row.bucket_unix)
    byUnix.set(unix, {
      timestamp: new Date(unix * 1000).toISOString(),
      requestCount: numberValue(row.request_count),
      p95Ms: numberValue(row.p95_ms),
      errorRate: numberValue(row.error_rate),
    })
  }
  const series: SeriesPoint[] = []
  for (let index = 0; index < count; index += 1) {
    const time = end - (count - 1 - index) * bucketMs
    const unix = time / 1000
    series.push(byUnix.get(unix) ?? {
      timestamp: new Date(time).toISOString(),
      requestCount: 0,
      p95Ms: 0,
      errorRate: 0,
    })
  }
  return series
}

function mapOperation(row: Record<string, unknown>): OperationMetrics {
  return {
    operationName: String(row.operation_name ?? ''),
    requestCount: numberValue(row.request_count),
    avgMs: numberValue(row.avg_ms),
    p50Ms: numberValue(row.p50_ms),
    p95Ms: numberValue(row.p95_ms),
    p99Ms: numberValue(row.p99_ms),
    errorRate: numberValue(row.error_rate),
  }
}

function mapOperationEvent(row: Record<string, unknown>): OperationEventRow {
  const event: OperationEventRow = {
    timestamp: String(row.event_timestamp ?? row.timestamp),
    serviceName: String(row.service_name),
    durationMs: numberValue(row.duration_ms),
    httpStatus: numberValue(row.http_status),
    graphqlErrorCount: numberValue(row.graphql_error_count),
    networkError: numberValue(row.network_error) === 1,
  }
  const errorMessage = String(row.error_message ?? '')
  if (errorMessage) event.errorMessage = errorMessage
  const source = String(row.source ?? '')
  if (source === 'apollo-client' || source === 'http-server') event.source = source
  return event
}

function numberValue(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function mapEvent(row: Record<string, unknown>): StoredApiEvent {
  const event: StoredApiEvent = {
    organizationId: String(row.organization_id),
    projectId: String(row.project_id),
    timestamp: String(row.timestamp),
    serviceName: String(row.service_name),
    operationName: String(row.operation_name),
    operationType: String(row.operation_type) as ApiEvent['operationType'],
    durationMs: numberValue(row.duration_ms),
    httpStatus: numberValue(row.http_status),
    graphqlErrorCount: numberValue(row.graphql_error_count),
    networkError: numberValue(row.network_error) === 1,
  }
  const errorMessage = String(row.error_message ?? '')
  const traceId = String(row.trace_id ?? '')
  const spanId = String(row.span_id ?? '')
  const source = String(row.source ?? '')
  const responseBytes = numberValue(row.response_bytes)
  if (errorMessage) event.errorMessage = errorMessage
  if (traceId) event.traceId = traceId
  if (spanId) event.spanId = spanId
  if (source === 'apollo-client' || source === 'http-server') event.source = source as EventSource
  if (responseBytes > 0) event.responseBytes = responseBytes
  return event
}

export const clickhouseClient = new ApiEventStore()
