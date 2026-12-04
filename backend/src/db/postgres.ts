import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { Pool, type QueryResult, type QueryResultRow } from 'pg'
import { generateSessionToken, hashPassword, verifyPassword } from '../auth/password'
import { generateApiKey, hashApiKey } from '../keys'
import {
  DEV_ORGANIZATION_ID,
  DEV_PROJECT_ID,
  type MemberRole,
  type ProjectScope,
  type PublicUser,
  type SessionUser,
} from '../types'

const DEFAULT_DATABASE_URL = 'postgres://postgres:postgres@localhost:5433/tracelyt'

export class PostgresConfigDB {
  private readonly pool: Pool
  private closed = false

  constructor(connectionString = process.env.DATABASE_URL || DEFAULT_DATABASE_URL) {
    this.pool = new Pool({ connectionString })
  }

  async connect(): Promise<void> {
    await this.pool.query('SELECT 1')
    console.log('[PostgreSQL] Connected')
  }

  async migrate(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)

    const directory = path.join(process.cwd(), 'migrations', 'postgres')
    const files = readdirSync(directory).filter((file) => file.endsWith('.sql')).sort()
    for (const file of files) {
      const applied = await this.pool.query('SELECT 1 FROM schema_migrations WHERE id = $1', [file])
      if ((applied.rowCount ?? 0) > 0) continue
      const sql = readFileSync(path.join(directory, file), 'utf8')
      const client = await this.pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file])
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    }
  }

  async findActiveKey(apiKey: string): Promise<ProjectScope | null> {
    const result = await this.pool.query<{ organization_id: string; project_id: string }>(
      `SELECT p.organization_id, p.id AS project_id
       FROM api_keys k
       JOIN projects p ON p.id = k.project_id
       WHERE k.key_hash = $1
         AND k.revoked_at IS NULL`,
      [hashApiKey(apiKey)],
    )
    const row = result.rows[0]
    if (!row) return null
    return { organizationId: row.organization_id, projectId: row.project_id }
  }

  async seedDevProject(): Promise<{ organizationId: string; projectId: string; apiKey?: string }> {
    await this.pool.query(
      `INSERT INTO organizations (id, name)
       VALUES ($1, 'ACSI')
       ON CONFLICT (id) DO NOTHING`,
      [DEV_ORGANIZATION_ID],
    )
    await this.pool.query(
      `INSERT INTO projects (id, organization_id, name, slug)
       VALUES ($1, $2, 'Eurocampings GraphQL', 'eurocampings-graphql')
       ON CONFLICT (id) DO NOTHING`,
      [DEV_PROJECT_ID, DEV_ORGANIZATION_ID],
    )

    const existing = await this.pool.query(
      `SELECT id FROM api_keys WHERE project_id = $1 AND revoked_at IS NULL LIMIT 1`,
      [DEV_PROJECT_ID],
    )
    if ((existing.rowCount ?? 0) > 0) {
      return { organizationId: DEV_ORGANIZATION_ID, projectId: DEV_PROJECT_ID }
    }

    const generated = generateApiKey()
    await this.pool.query(
      `INSERT INTO api_keys (project_id, key_hash, prefix)
       VALUES ($1, $2, $3)`,
      [DEV_PROJECT_ID, generated.hash, generated.prefix],
    )
    return {
      organizationId: DEV_ORGANIZATION_ID,
      projectId: DEV_PROJECT_ID,
      apiKey: generated.raw,
    }
  }

  async countProjects(): Promise<number> {
    const result = await this.pool.query<{ count: string }>('SELECT count(*)::text AS count FROM projects')
    return Number(result.rows[0]?.count ?? 0)
  }

  async createProject(input: {
    organizationId: string
    name: string
    slug: string
  }): Promise<{ ok: true; id: string } | { ok: false; error: 'conflict' }> {
    try {
      const result = await this.pool.query<{ id: string }>(
        `INSERT INTO projects (organization_id, name, slug)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [input.organizationId, input.name, input.slug],
      )
      return { ok: true, id: result.rows[0].id }
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code === '23505') return { ok: false, error: 'conflict' }
      throw error
    }
  }

  async seedOwner(input: {
    organizationId: string
    email: string
    name: string
    password: string
  }): Promise<void> {
    const existing = await this.pool.query('SELECT id FROM users WHERE email = $1', [input.email.toLowerCase()])
    if ((existing.rowCount ?? 0) > 0) return
    const passwordHash = await hashPassword(input.password)
    const user = await this.pool.query<{ id: string }>(
      `INSERT INTO users (email, name, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [input.email.toLowerCase(), input.name, passwordHash],
    )
    await this.pool.query(
      `INSERT INTO memberships (user_id, organization_id, role)
       VALUES ($1, $2, 'owner')
       ON CONFLICT DO NOTHING`,
      [user.rows[0].id, input.organizationId],
    )
  }

  async login(email: string, password: string): Promise<{ token: string; user: PublicUser } | null> {
    const result = await this.pool.query<{
      id: string
      email: string
      name: string
      password_hash: string
      role: MemberRole
    }>(
      `SELECT u.id, u.email, u.name, u.password_hash, m.role
       FROM users u
       JOIN memberships m ON m.user_id = u.id
       WHERE u.email = $1
       LIMIT 1`,
      [email.toLowerCase()],
    )
    const row = result.rows[0]
    if (!row) return null
    if (!(await verifyPassword(password, row.password_hash))) return null
    const token = generateSessionToken()
    await this.pool.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES ($1, $2, now() + interval '7 days')`,
      [hashApiKey(token), row.id],
    )
    return {
      token,
      user: { id: row.id, email: row.email, name: row.name, role: row.role },
    }
  }

  async findSession(token: string): Promise<SessionUser | null> {
    const result = await this.pool.query<{
      id: string
      email: string
      name: string
      role: MemberRole
      organization_id: string
    }>(
      `SELECT u.id, u.email, u.name, m.role, m.organization_id
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN memberships m ON m.user_id = u.id
       WHERE s.token_hash = $1
         AND s.expires_at > now()
       LIMIT 1`,
      [hashApiKey(token)],
    )
    const row = result.rows[0]
    if (!row) return null
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      organizationId: row.organization_id,
    }
  }

  async logout(token: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashApiKey(token)])
  }

  async listUsers(organizationId: string): Promise<PublicUser[]> {
    const result = await this.pool.query<PublicUser>(
      `SELECT u.id, u.email, u.name, m.role
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1
       ORDER BY u.email`,
      [organizationId],
    )
    return result.rows
  }

  async countSeats(organizationId: string): Promise<number> {
    const result = await this.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM memberships
       WHERE $1 = '' OR organization_id::text = $1`,
      [organizationId],
    )
    return Number(result.rows[0]?.count ?? 0)
  }

  async inviteUser(input: {
    organizationId: string
    email: string
    name: string
    password: string
    role: MemberRole
  }): Promise<{ ok: true; user: PublicUser } | { ok: false; error: 'exists' }> {
    const existing = await this.pool.query('SELECT id FROM users WHERE email = $1', [input.email.toLowerCase()])
    if ((existing.rowCount ?? 0) > 0) return { ok: false, error: 'exists' }
    const passwordHash = await hashPassword(input.password)
    const user = await this.pool.query<{ id: string }>(
      `INSERT INTO users (email, name, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [input.email.toLowerCase(), input.name, passwordHash],
    )
    await this.pool.query(
      `INSERT INTO memberships (user_id, organization_id, role) VALUES ($1, $2, $3)`,
      [user.rows[0].id, input.organizationId, input.role],
    )
    return {
      ok: true,
      user: {
        id: user.rows[0].id,
        email: input.email.toLowerCase(),
        name: input.name,
        role: input.role,
      },
    }
  }

  query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, params)
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.pool.end()
  }
}

export const pgClient = new PostgresConfigDB()
