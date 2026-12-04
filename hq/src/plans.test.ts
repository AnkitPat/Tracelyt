import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { PLAN_CATALOG, planLicenseEnv } from './plans'

describe('PLAN_CATALOG', () => {
  it('matches the sold SKU table', () => {
    assert.equal(PLAN_CATALOG.starter.seats, 5)
    assert.equal(PLAN_CATALOG.starter.monthlyEvents, 1_000_000)
    assert.equal(PLAN_CATALOG.growth.retentionDays, 90)
    assert.equal(PLAN_CATALOG.enterprise.maxProjects, 100)
  })

  it('maps a plan to LICENSE_* env', () => {
    const env = planLicenseEnv('starter', 'ACME')
    assert.equal(env.LICENSE_PLAN_NAME, 'starter')
    assert.equal(env.LICENSE_SEATS, '5')
    assert.equal(env.INSTANCE_ORG_NAME, 'ACME')
  })
})
