import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { Pool } from 'pg'
import type { PlanId } from './plans'
import type { ClientRecord, ClientStore, UsageSnapshot } from './types'

const DEFAULT_URL = 'postgres://postgres:postgres@localhost:5433/tracelyt_hq'

interface ClientRow {
  id: string
  name: string
  slug: string
  domain: string
  usage_base_url: string
  plan: PlanId
  status: ClientRecord['status']
  owner_email: string
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
  hq_token_hash: string | null
  last_usage_json: UsageSnapshot | null
  usage_at: Date | null
  ingest_key_last_shown_at: Date | null
  last_error: string | null
  created_at: Date
}

function mapRow(row: ClientRow): ClientRecord {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    domain: row.domain,
    usageBaseUrl: row.usage_base_url,
    plan: row.plan,
    status: row.status,
    ownerEmail: row.owner_email,
    stripeCustomerId: row.stripe_customer_id,
    stripeSubscriptionId: row.stripe_subscription_id,
    hqTokenHash: row.hq_token_hash,
    lastUsage: row.last_usage_json,
    usageAt: row.usage_at ? row.usage_at.toISOString() : null,
    ingestKeyLastShownAt: row.ingest_key_last_shown_at ? row.ingest_key_last_shown_at.toISOString() : null,
    lastError: row.last_error,
    createdAt: row.created_at.toISOString(),
  }
}

export class HqPostgres implements ClientStore {
  private readonly pool: Pool

  constructor(url = process.env.HQ_DATABASE_URL || DEFAULT_URL) {
    this.pool = new Pool({ connectionString: url })
  }

  async ensureDatabase(): Promise<void> {
    const url = new URL(process.env.HQ_DATABASE_URL || DEFAULT_URL)
    const dbName = url.pathname.replace('/', '') || 'tracelyt_hq'
    if (!/^[a-zA-Z0-9_]+$/.test(dbName)) throw new Error('invalid HQ database name')
    const admin = new URL(url)
    admin.pathname = '/postgres'
    const adminPool = new Pool({ connectionString: admin.toString() })
    try {
      await adminPool.query(`CREATE DATABASE ${dbName}`)
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code !== '42P04') throw error
    } finally {
      await adminPool.end()
    }
  }

  async migrate(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)
    const directory = path.join(process.cwd(), 'migrations')
    const files = readdirSync(directory).filter((file) => file.endsWith('.sql')).sort()
    for (const file of files) {
      const applied = await this.pool.query('SELECT 1 FROM schema_migrations WHERE id = $1', [file])
      if ((applied.rowCount ?? 0) > 0) continue
      const sql = readFileSync(path.join(directory, file), 'utf8')
      await this.pool.query(sql)
      await this.pool.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file])
    }
  }

  async findBySlug(slug: string): Promise<ClientRecord | null> {
    const result = await this.pool.query<ClientRow>('SELECT * FROM clients WHERE slug = $1', [slug])
    return result.rows[0] ? mapRow(result.rows[0]) : null
  }

  async findByDomain(domain: string): Promise<ClientRecord | null> {
    const result = await this.pool.query<ClientRow>('SELECT * FROM clients WHERE domain = $1', [domain])
    return result.rows[0] ? mapRow(result.rows[0]) : null
  }

  async list(): Promise<ClientRecord[]> {
    const result = await this.pool.query<ClientRow>('SELECT * FROM clients ORDER BY name')
    return result.rows.map(mapRow)
  }

  async insert(record: ClientRecord): Promise<ClientRecord> {
    await this.pool.query(
      `INSERT INTO clients (
        id, name, slug, domain, usage_base_url, plan, status, owner_email,
        stripe_customer_id, stripe_subscription_id, hq_token_hash, last_usage_json,
        usage_at, ingest_key_last_shown_at, last_error, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        record.id,
        record.name,
        record.slug,
        record.domain,
        record.usageBaseUrl,
        record.plan,
        record.status,
        record.ownerEmail,
        record.stripeCustomerId,
        record.stripeSubscriptionId,
        record.hqTokenHash,
        record.lastUsage ? JSON.stringify(record.lastUsage) : null,
        record.usageAt,
        record.ingestKeyLastShownAt,
        record.lastError,
        record.createdAt,
      ],
    )
    return record
  }

  async update(slug: string, patch: Partial<ClientRecord>): Promise<ClientRecord> {
    const current = await this.findBySlug(slug)
    if (!current) throw new Error(`unknown client ${slug}`)
    const next = { ...current, ...patch, slug: current.slug, id: current.id }
    await this.pool.query(
      `UPDATE clients SET
        name=$2, domain=$3, usage_base_url=$4, plan=$5, status=$6, owner_email=$7,
        stripe_customer_id=$8, stripe_subscription_id=$9, hq_token_hash=$10,
        last_usage_json=$11, usage_at=$12, ingest_key_last_shown_at=$13, last_error=$14
       WHERE slug=$1`,
      [
        slug,
        next.name,
        next.domain,
        next.usageBaseUrl,
        next.plan,
        next.status,
        next.ownerEmail,
        next.stripeCustomerId,
        next.stripeSubscriptionId,
        next.hqTokenHash,
        next.lastUsage ? JSON.stringify(next.lastUsage) : null,
        next.usageAt,
        next.ingestKeyLastShownAt,
        next.lastError,
      ],
    )
    return next
  }

  async remove(slug: string): Promise<void> {
    await this.pool.query('DELETE FROM clients WHERE slug = $1', [slug])
  }

  async close(): Promise<void> {
    await this.pool.end()
  }
}
