import type { ApiEvent, EventSource } from '@tracelyt/sdk'
import type { LicenseEntitlements } from './license'
import type { MetricsWindow } from './windows'

export const DEV_ORGANIZATION_ID = '00000000-0000-4000-8000-000000000001'
export const DEV_PROJECT_ID = '00000000-0000-4000-8000-000000000002'

export interface ProjectScope {
  organizationId: string
  projectId: string
}

export interface StoredApiEvent extends ApiEvent {
  organizationId: string
  projectId: string
}

export interface MetricsQuery {
  window: MetricsWindow
  serviceName?: string
  source?: EventSource
}

export interface OperationMetrics {
  operationName: string
  requestCount: number
  avgMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  errorRate: number
}

export interface MetricsSummary {
  requestCount: number
  requestsPerMinute: number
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
  summary: MetricsSummary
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
  source?: EventSource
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

export type MemberRole = 'owner' | 'admin' | 'analyst' | 'viewer'

export interface PublicUser {
  id: string
  email: string
  name: string
  role: MemberRole
}

export interface SessionUser extends PublicUser {
  organizationId: string
}

export interface UsageResponse {
  planName: string
  productName: string
  orgName: string
  eventsThisMonth: number
  monthlyEvents: number
  eventsPerMinute: number
  projects: number
  maxProjects: number
  seats: number
  seatLimit: number
  retentionDays: number
  ingestPaused: boolean
  warning: boolean
}

export interface QuotaDeps {
  license: LicenseEntitlements
  countEventsThisMonth: () => Promise<number>
  takeMinute: (count: number) => boolean
  countProjects: () => Promise<number>
  createProject: (input: {
    organizationId: string
    name: string
    slug: string
  }) => Promise<{ ok: true; id: string } | { ok: false; error: 'limit' | 'conflict' }>
}

export interface IdentityDeps {
  login: (email: string, password: string) => Promise<{ token: string; user: PublicUser } | null>
  findSession: (token: string) => Promise<SessionUser | null>
  logout: (token: string) => Promise<void>
  listUsers: (organizationId: string) => Promise<PublicUser[]>
  countSeats: (organizationId: string) => Promise<number>
  inviteUser: (input: {
    organizationId: string
    email: string
    name: string
    password: string
    role: MemberRole
  }) => Promise<{ ok: true; user: PublicUser } | { ok: false; error: 'seats' | 'exists' | 'forbidden_role' }>
}

export interface AppDeps {
  findActiveKey: (apiKey: string) => Promise<ProjectScope | null>
  findHqToken?: (token: string) => Promise<boolean>
  insertEvents: (events: StoredApiEvent[]) => Promise<void>
  queryMetrics: (scope: ProjectScope, query: MetricsQuery) => Promise<MetricsResponse>
  queryOperationEvents: (
    scope: ProjectScope,
    operationName: string,
    query: MetricsQuery,
  ) => Promise<OperationEventsResponse>
  queryServices: (scope: ProjectScope, query: MetricsQuery) => Promise<ServicesResponse>
  quota?: QuotaDeps
  identity?: IdentityDeps
}
