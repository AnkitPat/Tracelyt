import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { dbNameForNamespace, localCluster } from './local-cluster'

describe('localCluster', () => {
  it('creates isolated postgres and clickhouse databases', async () => {
    const created: string[] = []
    const cluster = localCluster({
      async createPostgresDb(name) {
        created.push(`pg:${name}`)
      },
      async createClickHouseDb(name) {
        created.push(`ch:${name}`)
      },
      async dropPostgresDb(name) {
        created.push(`drop-pg:${name}`)
      },
      async dropClickHouseDb(name) {
        created.push(`drop-ch:${name}`)
      },
    })
    await cluster.applyClient({
      NAMESPACE: 'client-acme',
      HQ_USAGE_TOKEN: 'hq_local',
    })
    assert.deepEqual(created, ['pg:client_acme', 'ch:client_acme'])
    assert.equal(await cluster.readHqToken('client-acme'), 'hq_local')
    assert.equal(await cluster.waitHealthy('https://acme.localhost', 1), true)
    await cluster.deleteNamespace('client-acme')
    assert.equal(created.includes('drop-pg:client_acme'), true)
  })

  it('sanitizes namespace to a database name', () => {
    assert.equal(dbNameForNamespace('client-acme'), 'client_acme')
  })
})
