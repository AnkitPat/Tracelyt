import type { PlanId } from './plans'

export type ClientStatus = 'provisioning' | 'active' | 'failed' | 'suspended'

export interface UsageSnapshot {
  planName: string
  eventsThisMonth: number
  monthlyEvents: number
  projects: number
  maxProjects: number
  seats: number
  seatLimit: number
  retentionDays: number
  ingestPaused: boolean
  warning: boolean
}

export interface ClientRecord {
  id: string
  name: string
  slug: string
  domain: string
  usageBaseUrl: string
  plan: PlanId
  status: ClientStatus
  ownerEmail: string
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
  hqTokenHash: string | null
  lastUsage: UsageSnapshot | null
  usageAt: string | null
  ingestKeyLastShownAt: string | null
  lastError: string | null
  createdAt: string
}

export interface CreateClientInput {
  name: string
  slug: string
  domain: string
  plan: PlanId
  ownerEmail: string
}

export interface OneTimeSecrets {
  ingestUrl: string
  projectId: string
  ingestKey: string
  hqToken: string
  ownerPassword: string
}

export interface InvoiceRow {
  id: string
  amountDue: number
  currency: string
  status: string
  periodStart: string | null
  periodEnd: string | null
  paid: boolean
}

export interface ClientStore {
  findBySlug(slug: string): Promise<ClientRecord | null>
  findByDomain(domain: string): Promise<ClientRecord | null>
  list(): Promise<ClientRecord[]>
  insert(record: ClientRecord): Promise<ClientRecord>
  update(slug: string, patch: Partial<ClientRecord>): Promise<ClientRecord>
  remove(slug: string): Promise<void>
}

export interface StripeBilling {
  createCustomerAndSubscription(input: {
    name: string
    email: string
    plan: PlanId
  }): Promise<{ customerId: string; subscriptionId: string }>
  cancelSubscription(subscriptionId: string): Promise<void>
  pauseSubscription(subscriptionId: string): Promise<void>
  resumeSubscription(subscriptionId: string): Promise<void>
  collectionStatus(customerId: string): Promise<'ok' | 'past_due' | 'none'>
  listInvoices(customerId: string): Promise<InvoiceRow[]>
}

export interface Cluster {
  applyClient(vars: Record<string, string>): Promise<void>
  waitHealthy(usageBaseUrl: string, timeoutMs: number): Promise<boolean>
  waitJob(namespace: string, timeoutMs: number): Promise<boolean>
  scaleApp(namespace: string, replicas: number): Promise<void>
  readHqToken(namespace: string): Promise<string | null>
  deleteNamespace(namespace: string): Promise<void>
}

export interface UsageClient {
  fetchUsage(usageBaseUrl: string, hqToken: string): Promise<UsageSnapshot>
}
