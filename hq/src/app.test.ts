import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { buildHqApp } from './app'
import { MemoryClientStore } from './memory-store'
import type { Cluster, StripeBilling, UsageClient } from './types'

const stripe: StripeBilling = {
  async createCustomerAndSubscription() {
    return { customerId: 'cus_1', subscriptionId: 'sub_1' }
  },
  async cancelSubscription() {},
  async pauseSubscription() {},
  async resumeSubscription() {},
  async collectionStatus() {
    return 'ok'
  },
  async listInvoices() {
    return [{
      id: 'in_1',
      amountDue: 4900,
      currency: 'usd',
      status: 'paid',
      periodStart: '2026-11-01',
      periodEnd: '2026-12-01',
      paid: true,
    }]
  },
}

const cluster: Cluster = {
  async applyClient() {},
  async waitHealthy() {
    return true
  },
  async waitJob() {
    return true
  },
  async scaleApp() {},
  async readHqToken() {
    return 'hq_stored'
  },
  async deleteNamespace() {},
}

const usage: UsageClient = {
  async fetchUsage() {
    return {
      planName: 'starter',
      eventsThisMonth: 10,
      monthlyEvents: 1_000_000,
      projects: 1,
      maxProjects: 10,
      seats: 1,
      seatLimit: 5,
      retentionDays: 30,
      ingestPaused: false,
      warning: false,
    }
  },
}

describe('HQ API', () => {
  const store = new MemoryClientStore()
  const app = buildHqApp({
    ownerEmail: 'you@tracelyt.io',
    ownerPassword: 'secret',
    store,
    stripe,
    cluster,
    usage,
  })

  after(async () => {
    await app.close()
  })

  async function login() {
    const response = await app.inject({
      method: 'POST',
      url: '/api/login',
      payload: { email: 'you@tracelyt.io', password: 'secret' },
    })
    assert.equal(response.statusCode, 200)
    return response.json().token as string
  }

  it('rejects a bad login', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/login',
      payload: { email: 'you@tracelyt.io', password: 'nope' },
    })
    assert.equal(response.statusCode, 401)
  })

  it('creates a client and lists it', async () => {
    const token = await login()
    const created = await app.inject({
      method: 'POST',
      url: '/api/clients',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'ACME',
        slug: 'acme',
        domain: 'acme.localhost',
        plan: 'starter',
        ownerEmail: 'owner@acme.localhost',
      },
    })
    assert.equal(created.statusCode, 201)
    assert.equal(created.json().client.status, 'active')
    assert.match(created.json().secrets.ingestKey, /^tl_/)

    const listed = await app.inject({
      method: 'GET',
      url: '/api/clients',
      headers: { authorization: `Bearer ${token}` },
    })
    assert.equal(listed.statusCode, 200)
    assert.equal(listed.json().clients[0].stripeStatus, 'ok')
    assert.equal(listed.json().clients[0].namespace, 'client-acme')
  })

  it('rejects a duplicate slug', async () => {
    const token = await login()
    const response = await app.inject({
      method: 'POST',
      url: '/api/clients',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'ACME 2',
        slug: 'acme',
        domain: 'other.localhost',
        plan: 'growth',
        ownerEmail: 'owner@acme.localhost',
      },
    })
    assert.equal(response.statusCode, 409)
  })

  it('returns invoices for a client', async () => {
    const token = await login()
    const response = await app.inject({
      method: 'GET',
      url: '/api/clients/acme/invoices',
      headers: { authorization: `Bearer ${token}` },
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().invoices[0].id, 'in_1')
  })

  it('suspends and resumes', async () => {
    const token = await login()
    const suspended = await app.inject({
      method: 'POST',
      url: '/api/clients/acme/suspend',
      headers: { authorization: `Bearer ${token}` },
    })
    assert.equal(suspended.json().client.status, 'suspended')
    const resumed = await app.inject({
      method: 'POST',
      url: '/api/clients/acme/resume',
      headers: { authorization: `Bearer ${token}` },
    })
    assert.equal(resumed.json().client.status, 'active')
  })

  it('deletes a client', async () => {
    const token = await login()
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/clients/acme',
      headers: { authorization: `Bearer ${token}` },
    })
    assert.equal(response.statusCode, 200)
    const listed = await app.inject({
      method: 'GET',
      url: '/api/clients',
      headers: { authorization: `Bearer ${token}` },
    })
    assert.equal(listed.json().clients.length, 0)
  })
})
