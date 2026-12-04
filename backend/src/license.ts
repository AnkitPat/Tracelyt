export interface LicenseEntitlements {
  planName: string
  productName: string
  orgName: string
  seats: number
  monthlyEvents: number
  eventsPerMinute: number
  maxProjects: number
  retentionDays: number
}

function positiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid license integer: ${value}`)
  }
  return parsed
}

export function loadLicenseFromEnv(env: NodeJS.ProcessEnv = process.env): LicenseEntitlements {
  const retentionDays = positiveInt(env.LICENSE_RETENTION_DAYS, 30)
  if (retentionDays < 1 || retentionDays > 365) {
    throw new Error('LICENSE_RETENTION_DAYS must be between 1 and 365')
  }
  return {
    planName: env.LICENSE_PLAN_NAME || 'starter',
    productName: env.INSTANCE_PRODUCT_NAME || env.NEXT_PUBLIC_PRODUCT_NAME || 'Tracelyt',
    orgName: env.INSTANCE_ORG_NAME || 'Customer',
    seats: positiveInt(env.LICENSE_SEATS, 5),
    monthlyEvents: positiveInt(env.LICENSE_MONTHLY_EVENTS, 1_000_000),
    eventsPerMinute: positiveInt(env.LICENSE_EVENTS_PER_MINUTE, 600),
    maxProjects: positiveInt(env.LICENSE_MAX_PROJECTS, 10),
    retentionDays,
  }
}

export function monthKey(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export class MinuteLimiter {
  private windowStart = 0
  private count = 0

  take(n: number, limit: number, now = Date.now()): boolean {
    const window = Math.floor(now / 60_000)
    if (window !== this.windowStart) {
      this.windowStart = window
      this.count = 0
    }
    if (this.count + n > limit) return false
    this.count += n
    return true
  }
}
