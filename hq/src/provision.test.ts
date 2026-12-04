import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MemoryClientStore } from './memory-store'
import { provisionClient } from './provision'
import type { Cluster, CreateClientInput, StripeBilling, UsageClient, UsageSnapshot } from './types'

const input: CreateClientInput = {
  name: 'ACME',
  slug: 'acme',
  domain: 'acme.localhost',
  plan: 'starter',
  ownerEmail: 'owner@acme.localhost',
}

const usageSnapshot: UsageSnapshot = {
  planName: 'starter',
  eventsThisMonth: 0,
  monthlyEvents: 1_000_000,
  projects: 1,
  maxProjects: 10,
  seats: 1,
  seatLimit: 5,
  retentionDays: 30,
  ingestPaused: false,
  warning: false,
}

function stripeStub(options?: { failCreate?: boolean; cancelled?: string[] }): StripeBilling {
  const cancelled = options?.cancelled ?? []
  return {
    async createCustomerAndSubscription() {
      if (options?.failCreate) throw new Error('stripe down')
      return { customerId: 'cus_1', subscriptionId: 'sub_1' }
    },
    async cancelSubscription(id) {
      cancelled.push(id)
    },
    async pauseSubscription() {},
    async resumeSubscription() {},
    async collectionStatus() {
      return 'ok'
    },
    async listInvoices() {
      return []
    },
  }
}

function clusterStub(options?: { applyCalls?: number; failApply?: boolean; unhealthy?: boolean }): Cluster {
  return {
    async applyClient() {
      options && (options.applyCalls = (options.applyCalls ?? 0) + 1)
      if (options?.failApply) throw new Error('kubectl apply failed')
    },
    async waitHealthy() {
      return !options?.unhealthy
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
}

const usage: UsageClient = {
  async fetchUsage() {
    return usageSnapshot
  },
}

describe('provisionClient', () => {
  it('does not touch the cluster when Stripe fails', async () => {
    const applyCalls = { applyCalls: 0 }
    const store = new MemoryClientStore()
    const result = await provisionClient(input, {
      store,
      stripe: stripeStub({ failCreate: true }),
      cluster: clusterStub(applyCalls),
      usage,
    })
    assert.equal(result.client.status, 'failed')
    assert.equal(applyCalls.applyCalls, 0)
    assert.equal(result.secrets, undefined)
  })

  it('cancels Stripe when apply fails', async () => {
    const cancelled: string[] = []
    const store = new MemoryClientStore()
    const result = await provisionClient(input, {
      store,
      stripe: stripeStub({ cancelled }),
      cluster: clusterStub({ failApply: true }),
      usage,
    })
    assert.equal(result.client.status, 'failed')
    assert.deepEqual(cancelled, ['sub_1'])
  })

  it('cancels Stripe when health times out', async () => {
    const cancelled: string[] = []
    const result = await provisionClient(input, {
      store: new MemoryClientStore(),
      stripe: stripeStub({ cancelled }),
      cluster: clusterStub({ unhealthy: true }),
      usage,
    })
    assert.equal(result.client.status, 'failed')
    assert.equal(result.client.lastError, 'Instance health check timed out')
    assert.deepEqual(cancelled, ['sub_1'])
  })

  it('returns one-time secrets on success', async () => {
    const result = await provisionClient(input, {
      store: new MemoryClientStore(),
      stripe: stripeStub(),
      cluster: clusterStub(),
      usage,
    })
    assert.equal(result.client.status, 'active')
    assert.match(result.secrets!.ingestKey, /^tl_/)
    assert.match(result.secrets!.hqToken, /^hq_/)
    assert.equal(result.secrets!.ingestUrl, 'https://acme.localhost/api/v1/events')
  })

  it('retries a failed client without creating a second subscription', async () => {
    const store = new MemoryClientStore()
    let creates = 0
    const stripe: StripeBilling = {
      ...stripeStub(),
      async createCustomerAndSubscription() {
        creates += 1
        return { customerId: 'cus_1', subscriptionId: 'sub_1' }
      },
    }
    await provisionClient(input, {
      store,
      stripe,
      cluster: clusterStub({ failApply: true }),
      usage,
    })
    const second = await provisionClient(input, {
      store,
      stripe,
      cluster: clusterStub(),
      usage,
    })
    assert.equal(creates, 1)
    assert.equal(second.client.status, 'active')
  })
})
