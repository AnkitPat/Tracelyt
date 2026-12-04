import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { buildApp } from './app'
import type { AppDeps, MetricsResponse, StoredApiEvent } from './types'

const scope = { organizationId: 'org-1', projectId: 'proj-1' }

function event() {
  return {
    timestamp: '2026-11-13T12:00:00.000Z',
    serviceName: 'eurocampings-graphql',
    operationName: 'SearchCampsites',
    operationType: 'query',
    durationMs: 420,
    httpStatus: 200,
    graphqlErrorCount: 0,
    networkError: false,
  }
}

function metrics(): MetricsResponse {
  return {
    projectId: scope.projectId,
    window: '5m',
    summary: {
      requestCount: 2,
      requestsPerMinute: 0.4,
      avgMs: 400,
      p50Ms: 400,
      p95Ms: 800,
      p99Ms: 800,
      errorRate: 0.5,
    },
    operations: [],
    series: [],
  }
}

describe('ingest and metrics routes', () => {
  const stored: StoredApiEvent[] = []
  const deps: AppDeps = {
    async findActiveKey(apiKey) {
      if (apiKey === 'good-key') return scope
      return null
    },
    async insertEvents(events) {
      stored.push(...events)
    },
    async queryMetrics() {
      return metrics()
    },
    async queryOperationEvents() {
      return {
        projectId: scope.projectId,
        operationName: 'SearchCampsites',
        window: '5m' as const,
        summary: {
          operationName: 'SearchCampsites',
          requestCount: 0,
          avgMs: 0,
          p50Ms: 0,
          p95Ms: 0,
          p99Ms: 0,
          errorRate: 0,
        },
        events: [],
      }
    },
    async queryServices() {
      return { projectId: scope.projectId, window: '5m' as const, services: [] }
    },
  }
  const app = buildApp(deps)

  after(async () => {
    await app.close()
  })

  it('rejects a missing API key', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      payload: { events: [event()] },
    })
    assert.equal(response.statusCode, 401)
  })

  it('rejects an unknown API key', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: { authorization: 'Bearer nope' },
      payload: { events: [event()] },
    })
    assert.equal(response.statusCode, 401)
  })

  it('stores a valid batch under the key project and drops variables', async () => {
    stored.length = 0
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: { authorization: 'Bearer good-key' },
      payload: {
        events: [{
          ...event(),
          variables: { password: 'super-secret-password' },
          authorization: 'Bearer hidden',
          organizationId: 'attacker',
          projectId: 'attacker',
        }],
      },
    })
    assert.equal(response.statusCode, 202)
    assert.equal(stored.length, 1)
    assert.equal(stored[0].organizationId, 'org-1')
    assert.equal(stored[0].projectId, 'proj-1')
    assert.equal(JSON.stringify(stored[0]).includes('super-secret-password'), false)
    assert.equal(JSON.stringify(stored[0]).includes('hidden'), false)
  })

  it('returns the failing event index', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: { authorization: 'Bearer good-key' },
      payload: { events: [event(), { ...event(), durationMs: -5 }] },
    })
    assert.equal(response.statusCode, 400)
    assert.deepEqual(response.json(), {
      error: 'Invalid event',
      index: 1,
      message: 'durationMs must be a non-negative number',
    })
  })

  it('rejects a batch larger than 100 events', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: { authorization: 'Bearer good-key' },
      payload: { events: Array.from({ length: 101 }, () => event()) },
    })
    assert.equal(response.statusCode, 400)
    assert.equal(response.json().index, -1)
  })

  it('returns metrics only for the key project', async () => {
    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/projects/other-project/metrics?window=5m',
      headers: { authorization: 'Bearer good-key' },
    })
    assert.equal(forbidden.statusCode, 403)

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/v1/projects/proj-1/metrics?window=5m',
      headers: { authorization: 'Bearer good-key' },
    })
    assert.equal(allowed.statusCode, 200)
    assert.equal(allowed.json().summary.errorRate, 0.5)
    assert.equal(allowed.json().summary.p95Ms, 800)
  })

  it('serves health', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health' })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().status, 'ok')
  })

  it('does not expose the AI investigator stub', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/investigate',
      payload: { serviceName: 'eurocampings-graphql' },
    })
    assert.equal(response.statusCode, 404)
  })

  it('rejects an unsupported metrics window', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/projects/proj-1/metrics?window=24h',
      headers: { authorization: 'Bearer good-key' },
    })
    assert.equal(response.statusCode, 400)
    assert.equal(response.json().error, 'window must be 5m, 15m, or 1h')
  })
})

describe('instance quotas and seats', () => {
  it('rejects ingest when the monthly event budget is exhausted', async () => {
    const quotaApp = buildApp({
      ...baseDeps(),
      quota: {
        license: {
          planName: 'starter',
          productName: 'Tracelyt',
          orgName: 'ACSI',
          seats: 2,
          monthlyEvents: 2,
          eventsPerMinute: 100,
          maxProjects: 3,
          retentionDays: 30,
        },
        async countEventsThisMonth() {
          return 2
        },
        takeMinute() {
          return true
        },
        async countProjects() {
          return 1
        },
        async createProject() {
          return { ok: true, id: 'p2' }
        },
      },
    })
    const response = await quotaApp.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: { authorization: 'Bearer good-key' },
      payload: { events: [event()] },
    })
    assert.equal(response.statusCode, 429)
    assert.equal(response.json().error, 'Monthly event budget exceeded')
    await quotaApp.close()
  })

  it('blocks a new project when maxProjects is reached', async () => {
    const quotaApp = buildApp({
      ...baseDeps(),
      quota: {
        license: {
          planName: 'starter',
          productName: 'Tracelyt',
          orgName: 'ACSI',
          seats: 5,
          monthlyEvents: 1000,
          eventsPerMinute: 100,
          maxProjects: 1,
          retentionDays: 30,
        },
        async countEventsThisMonth() {
          return 0
        },
        takeMinute() {
          return true
        },
        async countProjects() {
          return 1
        },
        async createProject() {
          return { ok: true, id: 'p2' }
        },
      },
      identity: identityStub(),
    })
    const response = await quotaApp.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: 'Bearer sess_owner' },
      payload: { name: 'App two', slug: 'app-two' },
    })
    assert.equal(response.statusCode, 403)
    assert.equal(response.json().error, 'Project limit reached for this plan')
    await quotaApp.close()
  })

  it('blocks inviting a user beyond the seat limit', async () => {
    const quotaApp = buildApp({
      ...baseDeps(),
      quota: {
        license: {
          planName: 'starter',
          productName: 'Tracelyt',
          orgName: 'ACSI',
          seats: 1,
          monthlyEvents: 1000,
          eventsPerMinute: 100,
          maxProjects: 3,
          retentionDays: 30,
        },
        async countEventsThisMonth() {
          return 0
        },
        takeMinute() {
          return true
        },
        async countProjects() {
          return 1
        },
        async createProject() {
          return { ok: true, id: 'p2' }
        },
      },
      identity: identityStub({ seats: 1 }),
    })
    const response = await quotaApp.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { authorization: 'Bearer sess_owner' },
      payload: {
        email: 'analyst@localhost',
        name: 'Analyst',
        password: 'secret12',
        role: 'analyst',
      },
    })
    assert.equal(response.statusCode, 403)
    assert.equal(response.json().error, 'Seat limit reached for this plan')
    await quotaApp.close()
  })

  it('rejects ingest when the peak events-per-minute limiter trips', async () => {
    const quotaApp = buildApp({
      ...baseDeps(),
      quota: {
        license: {
          planName: 'starter',
          productName: 'Tracelyt',
          orgName: 'ACSI',
          seats: 5,
          monthlyEvents: 1000,
          eventsPerMinute: 1,
          maxProjects: 3,
          retentionDays: 30,
        },
        async countEventsThisMonth() {
          return 0
        },
        takeMinute() {
          return false
        },
        async countProjects() {
          return 1
        },
        async createProject() {
          return { ok: true, id: 'p2' }
        },
      },
    })
    const response = await quotaApp.inject({
      method: 'POST',
      url: '/api/v1/events',
      headers: { authorization: 'Bearer good-key' },
      payload: { events: [event()] },
    })
    assert.equal(response.statusCode, 429)
    assert.equal(response.json().error, 'Peak ingest rate exceeded')
    await quotaApp.close()
  })

  it('returns usage for the instance API key', async () => {
    const quotaApp = buildApp({
      ...baseDeps(),
      quota: {
        license: {
          planName: 'growth',
          productName: 'Observe',
          orgName: 'ACSI',
          seats: 5,
          monthlyEvents: 100,
          eventsPerMinute: 10,
          maxProjects: 3,
          retentionDays: 90,
        },
        async countEventsThisMonth() {
          return 80
        },
        takeMinute() {
          return true
        },
        async countProjects() {
          return 2
        },
        async createProject() {
          return { ok: true, id: 'p2' }
        },
      },
      identity: identityStub({ seats: 1 }),
    })
    const response = await quotaApp.inject({
      method: 'GET',
      url: '/api/v1/instance/usage',
      headers: { authorization: 'Bearer good-key' },
    })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().warning, true)
    assert.equal(response.json().ingestPaused, false)
    assert.equal(response.json().eventsThisMonth, 80)
    await quotaApp.close()
  })

  it('rejects a bad login', async () => {
    const quotaApp = buildApp({
      ...baseDeps(),
      identity: identityStub(),
    })
    const response = await quotaApp.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'owner@localhost', password: 'wrong' },
    })
    assert.equal(response.statusCode, 401)
    await quotaApp.close()
  })

  it('allows an HQ usage token on the usage endpoint', async () => {
    const quotaApp = buildApp({
      ...baseDeps(),
      async findHqToken(token) {
        return token === 'hq_ok'
      },
      quota: {
        license: {
          planName: 'starter',
          productName: 'Tracelyt',
          orgName: 'ACSI',
          seats: 5,
          monthlyEvents: 100,
          eventsPerMinute: 10,
          maxProjects: 3,
          retentionDays: 30,
        },
        async countEventsThisMonth() {
          return 1
        },
        takeMinute() {
          return true
        },
        async countProjects() {
          return 1
        },
        async createProject() {
          return { ok: true, id: 'p2' }
        },
      },
    })
    const denied = await quotaApp.inject({
      method: 'GET',
      url: '/api/v1/instance/usage',
      headers: { authorization: 'Bearer hq_nope' },
    })
    assert.equal(denied.statusCode, 401)
    const allowed = await quotaApp.inject({
      method: 'GET',
      url: '/api/v1/instance/usage',
      headers: { authorization: 'Bearer hq_ok' },
    })
    assert.equal(allowed.statusCode, 200)
    assert.equal(allowed.json().eventsThisMonth, 1)
    await quotaApp.close()
  })
})

function baseDeps(): AppDeps {
  const stored: StoredApiEvent[] = []
  return {
    async findActiveKey(apiKey) {
      if (apiKey === 'good-key') return scope
      return null
    },
    async insertEvents(events) {
      stored.push(...events)
    },
    async queryMetrics() {
      return metrics()
    },
    async queryOperationEvents() {
      return {
        projectId: scope.projectId,
        operationName: 'SearchCampsites',
        window: '5m',
        summary: {
          operationName: 'SearchCampsites',
          requestCount: 0,
          avgMs: 0,
          p50Ms: 0,
          p95Ms: 0,
          p99Ms: 0,
          errorRate: 0,
        },
        events: [],
      }
    },
    async queryServices() {
      return { projectId: scope.projectId, window: '5m', services: [] }
    },
  }
}

function identityStub(options?: { seats?: number }): NonNullable<AppDeps['identity']> {
  const owner = {
    id: 'u1',
    email: 'owner@localhost',
    name: 'Owner',
    role: 'owner' as const,
    organizationId: scope.organizationId,
  }
  return {
    async login(email, password) {
      if (email === 'owner@localhost' && password === 'devpassword') {
        return { token: 'sess_owner', user: owner }
      }
      return null
    },
    async findSession(token) {
      if (token === 'sess_owner') return owner
      return null
    },
    async logout() {},
    async listUsers() {
      return [owner]
    },
    async countSeats() {
      return options?.seats ?? 1
    },
    async inviteUser() {
      return { ok: true, user: { id: 'u2', email: 'a@x', name: 'A', role: 'analyst' } }
    },
  }
}
