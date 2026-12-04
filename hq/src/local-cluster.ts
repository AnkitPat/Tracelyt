import { Pool } from 'pg'
import type { Cluster } from './types'

export function dbNameForNamespace(namespace: string): string {
  const name = namespace.replace(/-/g, '_')
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Invalid database name ${name}`)
  return name
}

export interface LocalClusterDeps {
  createPostgresDb(name: string): Promise<void>
  createClickHouseDb(name: string): Promise<void>
  dropPostgresDb(name: string): Promise<void>
  dropClickHouseDb(name: string): Promise<void>
  tokens?: Map<string, string>
}

export function localCluster(deps: LocalClusterDeps): Cluster {
  const tokens = deps.tokens ?? new Map<string, string>()
  return {
    async applyClient(vars) {
      const namespace = vars.NAMESPACE
      const dbName = dbNameForNamespace(namespace)
      await deps.createPostgresDb(dbName)
      await deps.createClickHouseDb(dbName)
      if (vars.HQ_USAGE_TOKEN) tokens.set(namespace, vars.HQ_USAGE_TOKEN)
    },
    async waitHealthy() {
      return true
    },
    async waitJob() {
      return true
    },
    async scaleApp() {},
    async readHqToken(namespace) {
      return tokens.get(namespace) ?? null
    },
    async deleteNamespace(namespace) {
      const dbName = dbNameForNamespace(namespace)
      await deps.dropClickHouseDb(dbName).catch(() => undefined)
      await deps.dropPostgresDb(dbName).catch(() => undefined)
      tokens.delete(namespace)
    },
  }
}

export function dockerLocalCluster(): Cluster {
  const tokens = new Map<string, string>()
  const adminUrl = (process.env.HQ_DATABASE_URL || 'postgres://postgres:postgres@localhost:5433/tracelyt_hq')
    .replace(/\/[^/]+$/, '/postgres')
  const clickhouseUrl = process.env.CLICKHOUSE_URL || 'http://localhost:8123'
  const clickhouseUser = process.env.CLICKHOUSE_USER || 'default'
  const clickhousePassword = process.env.CLICKHOUSE_PASSWORD ?? 'tracelyt'

  async function pgQuery(sql: string) {
    const pool = new Pool({ connectionString: adminUrl })
    try {
      await pool.query(sql)
    } finally {
      await pool.end()
    }
  }

  async function chQuery(sql: string) {
    const response = await fetch(clickhouseUrl, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${clickhouseUser}:${clickhousePassword}`).toString('base64')}`,
      },
      body: sql,
    })
    if (!response.ok) {
      throw new Error(`ClickHouse ${response.status}: ${await response.text()}`)
    }
  }

  return localCluster({
    tokens,
    async createPostgresDb(name) {
      try {
        await pgQuery(`CREATE DATABASE ${name}`)
      } catch (error) {
        const code = (error as { code?: string }).code
        if (code !== '42P04') throw error
      }
    },
    async createClickHouseDb(name) {
      await chQuery(`CREATE DATABASE IF NOT EXISTS ${name}`)
    },
    async dropPostgresDb(name) {
      await pgQuery(`DROP DATABASE IF EXISTS ${name}`)
    },
    async dropClickHouseDb(name) {
      await chQuery(`DROP DATABASE IF EXISTS ${name}`)
    },
  })
}
