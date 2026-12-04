import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { buildApp } from './app'
import { clickhouseClient } from './db/clickhouse'
import { pgClient } from './db/postgres'
import { hashApiKey } from './keys'
import { migrate } from './migrate'
import type { StoredApiEvent } from './types'

function closeTo(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 0.001, `${actual} is not close to ${expected}`)
}

function liveApp() {
  return buildApp({
    findActiveKey: (key) => pgClient.findActiveKey(key),
    insertEvents: (events) => clickhouseClient.insertEvents(events),
    queryMetrics: (scope, query) => clickhouseClient.queryMetrics(scope, query),
    queryOperationEvents: (scope, operationName, query) =>
      clickhouseClient.queryOperationEvents(scope, operationName, query),
    queryServices: (scope, query) => clickhouseClient.queryServices(scope, query),
  })
}

async function seedProject(name: string) {
  const organizationId = randomUUID()
  const projectId = randomUUID()
  const apiKey = `tl_${randomUUID()}`
  await pgClient.query('INSERT INTO organizations (id, name) VALUES ($1, $2)', [organizationId, name])
  await pgClient.query(
    'INSERT INTO projects (id, organization_id, name, slug) VALUES ($1, $2, $3, $4)',
    [projectId, organizationId, name, `${name}-${projectId.slice(0, 8)}`],
  )
  await pgClient.query(
    'INSERT INTO api_keys (project_id, key_hash, prefix) VALUES ($1, $2, $3)',
    [projectId, hashApiKey(apiKey), name.slice(0, 12)],
  )
  return { organizationId, projectId, apiKey }
}

function baseEvent(organizationId: string, projectId: string, overrides: Partial<StoredApiEvent> = {}): StoredApiEvent {
  return {
    organizationId,
    projectId,
    timestamp: new Date().toISOString(),
    serviceName: 'eurocampings-graphql',
    operationName: 'SearchCampsites',
    operationType: 'query',
    durationMs: 420,
    httpStatus: 200,
    graphqlErrorCount: 0,
    networkError: false,
    source: 'apollo-client',
    ...overrides,
  }
}

describe('metrics API', () => {
  const organizationId = randomUUID()
  const projectId = randomUUID()
  const apiKey = `tl_${randomUUID()}`
  let apm: { organizationId: string; projectId: string; apiKey: string }

  before(async () => {
    await migrate()
    await pgClient.query('INSERT INTO organizations (id, name) VALUES ($1, $2)', [organizationId, 'Metrics test'])
    await pgClient.query(
      'INSERT INTO projects (id, organization_id, name, slug) VALUES ($1, $2, $3, $4)',
      [projectId, organizationId, 'Metrics', `metrics-${projectId.slice(0, 8)}`],
    )
    await pgClient.query(
      'INSERT INTO api_keys (project_id, key_hash, prefix) VALUES ($1, $2, $3)',
      [projectId, hashApiKey(apiKey), 'metrics'],
    )

    const now = Date.now()
    const events: StoredApiEvent[] = []
    for (let index = 1; index <= 21; index += 1) {
      events.push({
        organizationId,
        projectId,
        timestamp: new Date(now).toISOString(),
        serviceName: 'eurocampings-graphql',
        operationName: 'SearchCampsites',
        operationType: 'query',
        durationMs: index * 100,
        httpStatus: 200,
        graphqlErrorCount: 0,
        networkError: false,
      })
    }
    events.push({
      organizationId,
      projectId,
      timestamp: new Date(now).toISOString(),
      serviceName: 'eurocampings-graphql',
      operationName: 'GetNavigation',
      operationType: 'query',
      durationMs: 50,
      httpStatus: 200,
      graphqlErrorCount: 1,
      networkError: false,
    })
    events.push({
      organizationId,
      projectId,
      timestamp: new Date(now - 10 * 60 * 1000).toISOString(),
      serviceName: 'eurocampings-graphql',
      operationName: 'Ancient',
      operationType: 'query',
      durationMs: 999999,
      httpStatus: 500,
      graphqlErrorCount: 0,
      networkError: true,
    })
    await clickhouseClient.insertEvents(events)

    apm = await seedProject('apm-windows')
    await clickhouseClient.insertEvents([
      baseEvent(apm.organizationId, apm.projectId, {
        durationMs: 2800,
        graphqlErrorCount: 1,
        errorMessage: 'Availability timeout',
      }),
      baseEvent(apm.organizationId, apm.projectId, { durationMs: 420 }),
      baseEvent(apm.organizationId, apm.projectId, { durationMs: 350 }),
      baseEvent(apm.organizationId, apm.projectId, {
        operationName: 'GetCampingDetails',
        durationMs: 1200,
      }),
      baseEvent(apm.organizationId, apm.projectId, {
        serviceName: 'availability-service',
        operationName: 'GetAvailability',
        durationMs: 800,
      }),
      baseEvent(apm.organizationId, apm.projectId, {
        source: 'http-server',
        durationMs: 90,
        responseBytes: 2048,
      }),
      baseEvent(apm.organizationId, apm.projectId, {
        timestamp: new Date(now - 10 * 60 * 1000).toISOString(),
        operationName: 'Ancient',
        durationMs: 5000,
      }),
      baseEvent(apm.organizationId, apm.projectId, {
        timestamp: new Date(now - 50 * 60 * 1000).toISOString(),
        operationName: 'HourOld',
        durationMs: 100,
      }),
    ])
  })

  after(async () => {
    await pgClient.close()
    await clickhouseClient.close()
  })

  it('returns a 5-minute window with exact percentiles and error rate', async () => {
    const app = liveApp()
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/metrics?window=5m`,
      headers: { authorization: `Bearer ${apiKey}` },
    })
    assert.equal(response.statusCode, 200)
    const body = response.json()
    assert.equal(body.summary.requestCount, 22)
    closeTo(body.summary.requestsPerMinute, 22 / 5)
    closeTo(body.summary.errorRate, 1 / 22)
    assert.equal(body.operations.map((operation: { operationName: string }) => operation.operationName).includes('Ancient'), false)
    assert.ok(Array.isArray(body.series))
    assert.equal(body.series.length, 5)
    for (let index = 1; index < body.series.length; index += 1) {
      assert.ok(body.series[index].timestamp >= body.series[index - 1].timestamp)
    }

    const search = body.operations.find((operation: { operationName: string }) => operation.operationName === 'SearchCampsites')
    assert.ok(search)
    assert.equal(search.requestCount, 21)
    closeTo(search.avgMs, 1100)
    closeTo(search.p50Ms, 1100)
    closeTo(search.p95Ms, 2000)
    closeTo(search.p99Ms, 2100)
    closeTo(search.errorRate, 0)

    const navigation = body.operations.find((operation: { operationName: string }) => operation.operationName === 'GetNavigation')
    assert.equal(navigation.errorRate, 1)
    assert.equal(body.operations[0].operationName, 'SearchCampsites')
    await app.close()
  })

  it('includes older rows in 15m and 1h windows and isolates a service', async () => {
    const app = liveApp()
    const fifteen = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${apm.projectId}/metrics?window=15m`,
      headers: { authorization: `Bearer ${apm.apiKey}` },
    })
    assert.equal(fifteen.statusCode, 200)
    const fifteenBody = fifteen.json()
    assert.equal(fifteenBody.summary.requestCount, 7)
    assert.ok(fifteenBody.operations.some((operation: { operationName: string }) => operation.operationName === 'Ancient'))
    assert.equal(fifteenBody.operations.some((operation: { operationName: string }) => operation.operationName === 'HourOld'), false)
    assert.equal(fifteenBody.series.length, 15)

    const hour = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${apm.projectId}/metrics?window=1h`,
      headers: { authorization: `Bearer ${apm.apiKey}` },
    })
    assert.equal(hour.json().summary.requestCount, 8)
    assert.equal(hour.json().series.length, 12)

    const filtered = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${apm.projectId}/metrics?window=15m&serviceName=availability-service`,
      headers: { authorization: `Bearer ${apm.apiKey}` },
    })
    const filteredBody = filtered.json()
    assert.equal(filteredBody.summary.requestCount, 1)
    assert.deepEqual(filteredBody.operations.map((operation: { operationName: string }) => operation.operationName), ['GetAvailability'])

    const server = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${apm.projectId}/metrics?window=5m&source=http-server`,
      headers: { authorization: `Bearer ${apm.apiKey}` },
    })
    assert.equal(server.json().summary.requestCount, 1)
    closeTo(server.json().summary.avgMs, 90)
    await app.close()
  })

  it('returns the slowest events for an operation', async () => {
    const app = liveApp()
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${apm.projectId}/operations/SearchCampsites/events?window=5m`,
      headers: { authorization: `Bearer ${apm.apiKey}` },
    })
    assert.equal(response.statusCode, 200)
    const body = response.json()
    assert.equal(body.operationName, 'SearchCampsites')
    assert.equal(body.summary.requestCount, 4)
    assert.equal(body.events[0].durationMs, 2800)
    assert.equal(body.events[0].graphqlErrorCount, 1)
    assert.ok(body.events[0].durationMs >= body.events[1].durationMs)
    await app.close()
  })

  it('rolls up health by service', async () => {
    const app = liveApp()
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${apm.projectId}/services?window=5m`,
      headers: { authorization: `Bearer ${apm.apiKey}` },
    })
    assert.equal(response.statusCode, 200)
    const names = response.json().services.map((service: { serviceName: string }) => service.serviceName).sort()
    assert.deepEqual(names, ['availability-service', 'eurocampings-graphql'])
    const graphql = response.json().services.find((service: { serviceName: string }) => service.serviceName === 'eurocampings-graphql')
    assert.equal(graphql.requestCount, 5)
    await app.close()
  })
})
