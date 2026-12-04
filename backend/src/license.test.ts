import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loadLicenseFromEnv, MinuteLimiter, monthKey } from './license'

describe('loadLicenseFromEnv', () => {
  it('uses dedicated-instance defaults', () => {
    const license = loadLicenseFromEnv({})
    assert.equal(license.planName, 'starter')
    assert.equal(license.productName, 'Tracelyt')
    assert.equal(license.seats, 5)
    assert.equal(license.monthlyEvents, 1_000_000)
    assert.equal(license.maxProjects, 10)
    assert.equal(license.retentionDays, 30)
  })

  it('reads quota env from the instance license', () => {
    const license = loadLicenseFromEnv({
      LICENSE_PLAN_NAME: 'growth',
      INSTANCE_PRODUCT_NAME: 'Observe',
      INSTANCE_ORG_NAME: 'ACSI',
      LICENSE_SEATS: '12',
      LICENSE_MONTHLY_EVENTS: '50000',
      LICENSE_EVENTS_PER_MINUTE: '100',
      LICENSE_MAX_PROJECTS: '3',
      LICENSE_RETENTION_DAYS: '90',
    })
    assert.deepEqual(license, {
      planName: 'growth',
      productName: 'Observe',
      orgName: 'ACSI',
      seats: 12,
      monthlyEvents: 50000,
      eventsPerMinute: 100,
      maxProjects: 3,
      retentionDays: 90,
    })
  })

  it('rejects a retention outside 1-365 days', () => {
    assert.throws(() => loadLicenseFromEnv({ LICENSE_RETENTION_DAYS: '0' }))
  })
})

describe('monthKey', () => {
  it('uses UTC year-month', () => {
    assert.equal(monthKey(new Date('2026-11-21T23:00:00.000Z')), '2026-11')
  })
})

describe('MinuteLimiter', () => {
  it('rejects when the peak events per minute would be exceeded', () => {
    const limiter = new MinuteLimiter()
    assert.equal(limiter.take(50, 100, 1_000), true)
    assert.equal(limiter.take(51, 100, 1_000), false)
    assert.equal(limiter.take(1, 100, 61_000), true)
  })
})
