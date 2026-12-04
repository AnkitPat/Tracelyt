import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import Fastify from 'fastify'
import { TracelytClient, type ApiEventInput } from './client'
import { registerFastifyMonitoring, setMonitoredOperation } from './node-http'

class RecordingClient extends TracelytClient {
  readonly recorded: ApiEventInput[] = []

  constructor() {
    super({
      endpoint: 'http://localhost:4000',
      apiKey: 'test-key',
      serviceName: 'eurocampings-graphql',
      source: 'http-server',
      flushIntervalMs: 0,
    })
  }

  override record(input: ApiEventInput): void {
    this.recorded.push(input)
  }
}

describe('registerFastifyMonitoring', () => {
  it('records server duration, route template, and parsed GraphQL operation name', async () => {
    const client = new RecordingClient()
    const app = Fastify()
    registerFastifyMonitoring(app, client)
    app.post('/graphql', async (request, reply) => {
      setMonitoredOperation(request, {
        operationName: 'SearchCampsites',
        operationType: 'query',
        graphqlErrorCount: 1,
      })
      return reply.send({ ok: true })
    })

    const response = await app.inject({
      method: 'POST',
      url: '/graphql?raw=1',
      payload: { query: 'query SearchCampsites { campsites { id } }', variables: { password: 'secret' } },
    })
    assert.equal(response.statusCode, 200)
    assert.equal(client.recorded.length, 1)
    const event = client.recorded[0]
    assert.equal(event.operationName, 'SearchCampsites')
    assert.equal(event.operationType, 'query')
    assert.equal(event.httpStatus, 200)
    assert.equal(event.graphqlErrorCount, 1)
    assert.equal(event.networkError, false)
    assert.equal(event.source, 'http-server')
    assert.equal(event.responseBytes, Buffer.byteLength(JSON.stringify({ ok: true })))
    assert.ok(event.durationMs >= 0)
    assert.equal(JSON.stringify(event).includes('secret'), false)
    await app.close()
  })

  it('falls back to method and route template when GraphQL was not parsed', async () => {
    const client = new RecordingClient()
    const app = Fastify()
    registerFastifyMonitoring(app, client)
    app.get('/campsites/:id', async () => ({ ok: true }))

    await app.inject({ method: 'GET', url: '/campsites/abc-123' })
    assert.equal(client.recorded[0].operationName, 'GET /campsites/:id')
    await app.close()
  })
})
