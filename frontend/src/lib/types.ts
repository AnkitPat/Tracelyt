export type MetricsWindow = '5m' | '15m' | '1h'

export interface OperationMetrics {
  operationName: string
  requestCount: number
  avgMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  errorRate: number
}

export interface SeriesPoint {
  timestamp: string
  requestCount: number
  p95Ms: number
  errorRate: number
}

export interface MetricsResponse {
  projectId: string
  window: MetricsWindow
  summary: {
    requestCount: number
    requestsPerMinute: number
    avgMs: number
    p50Ms: number
    p95Ms: number
    p99Ms: number
    errorRate: number
  }
  operations: OperationMetrics[]
  series: SeriesPoint[]
}

export interface OperationEventRow {
  timestamp: string
  serviceName: string
  durationMs: number
  httpStatus: number
  graphqlErrorCount: number
  networkError: boolean
  errorMessage?: string
  source?: string
}

export interface OperationEventsResponse {
  projectId: string
  operationName: string
  window: MetricsWindow
  summary: OperationMetrics
  events: OperationEventRow[]
}

export interface ServiceMetrics {
  serviceName: string
  requestCount: number
  requestsPerMinute: number
  p95Ms: number
  errorRate: number
}

export interface ServicesResponse {
  projectId: string
  window: MetricsWindow
  services: ServiceMetrics[]
}
