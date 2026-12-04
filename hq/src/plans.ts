export type PlanId = 'starter' | 'growth' | 'enterprise'

export interface PlanEntitlements {
  id: PlanId
  seats: number
  monthlyEvents: number
  eventsPerMinute: number
  maxProjects: number
  retentionDays: number
}

export const PLAN_CATALOG: Record<PlanId, PlanEntitlements> = {
  starter: {
    id: 'starter',
    seats: 5,
    monthlyEvents: 1_000_000,
    eventsPerMinute: 600,
    maxProjects: 10,
    retentionDays: 30,
  },
  growth: {
    id: 'growth',
    seats: 15,
    monthlyEvents: 10_000_000,
    eventsPerMinute: 2_000,
    maxProjects: 25,
    retentionDays: 90,
  },
  enterprise: {
    id: 'enterprise',
    seats: 50,
    monthlyEvents: 50_000_000,
    eventsPerMinute: 5_000,
    maxProjects: 100,
    retentionDays: 365,
  },
}

export function isPlanId(value: string): value is PlanId {
  return value === 'starter' || value === 'growth' || value === 'enterprise'
}

export function planLicenseEnv(plan: PlanId, orgName: string): Record<string, string> {
  const entitlements = PLAN_CATALOG[plan]
  return {
    LICENSE_PLAN_NAME: plan,
    LICENSE_SEATS: String(entitlements.seats),
    LICENSE_MONTHLY_EVENTS: String(entitlements.monthlyEvents),
    LICENSE_EVENTS_PER_MINUTE: String(entitlements.eventsPerMinute),
    LICENSE_MAX_PROJECTS: String(entitlements.maxProjects),
    LICENSE_RETENTION_DAYS: String(entitlements.retentionDays),
    INSTANCE_ORG_NAME: orgName,
  }
}

export function stripePriceEnvKey(plan: PlanId): 'STRIPE_PRICE_STARTER' | 'STRIPE_PRICE_GROWTH' | 'STRIPE_PRICE_ENTERPRISE' {
  if (plan === 'starter') return 'STRIPE_PRICE_STARTER'
  if (plan === 'growth') return 'STRIPE_PRICE_GROWTH'
  return 'STRIPE_PRICE_ENTERPRISE'
}
