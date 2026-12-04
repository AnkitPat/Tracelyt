#!/usr/bin/env node
import { createHash, randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const { Pool } = createRequire(path.join(root, 'backend/package.json'))('pg')
const stateDir = path.join(root, 'var')
const stateFile = path.join(stateDir, 'local-instances.json')
const DEV_PROJECT_ID = '00000000-0000-4000-8000-000000000002'

function parseEnvFile(file) {
  if (!existsSync(file)) return {}
  const values = {}
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const separator = trimmed.indexOf('=')
    if (separator === -1) continue
    const key = trimmed.slice(0, separator)
    let value = trimmed.slice(separator + 1)
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    values[key] = value
  }
  return values
}

const fileEnv = { ...parseEnvFile(path.join(root, '.env')), ...parseEnvFile(path.join(root, 'backend/.env')) }
for (const [key, value] of Object.entries(fileEnv)) {
  if (process.env[key] === undefined) process.env[key] = value
}

const PG_PORT = process.env.TRACELYT_POSTGRES_PORT || '5433'

function postgresUrl(database) {
  return `postgres://postgres:postgres@localhost:${PG_PORT}/${database}`
}

const HQ_DB = process.env.HQ_DATABASE_URL || postgresUrl('tracelyt_hq')
const ADMIN_DB = postgresUrl('postgres')

function loadState() {
  if (!existsSync(stateFile)) return {}
  return JSON.parse(readFileSync(stateFile, 'utf8'))
}

function saveState(state) {
  mkdirSync(stateDir, { recursive: true })
  writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`)
}

function run(command, args, extraEnv = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed (${result.status ?? 'spawn'})`)
  }
}

function runQuiet(command, args) {
  return spawnSync(command, args, { cwd: root, encoding: 'utf8' })
}

function prefixStream(stream, prefix, write) {
  let buffer = ''
  stream.on('data', (chunk) => {
    buffer += String(chunk)
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) write(`${prefix}${line}\n`)
  })
  stream.on('end', () => {
    if (buffer) write(`${prefix}${buffer}\n`)
  })
}

async function waitHealthy() {
  for (let i = 0; i < 40; i += 1) {
    const pg = runQuiet('docker', ['inspect', '-f', '{{.State.Health.Status}}', 'tracelyt-postgres'])
    const ch = runQuiet('docker', ['inspect', '-f', '{{.State.Health.Status}}', 'tracelyt-clickhouse'])
    if (pg.stdout?.trim() === 'healthy' && ch.stdout?.trim() === 'healthy') return
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
  throw new Error('Postgres or ClickHouse did not become healthy. Is Docker Desktop running?')
}

async function ensureDocker() {
  const info = runQuiet('docker', ['info'])
  if (info.status !== 0) {
    throw new Error('Docker is not running. Open Docker Desktop, then retry.')
  }
  const up = spawnSync('docker', ['compose', 'up', '-d'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, TRACELYT_POSTGRES_PORT: PG_PORT },
  })
  if (up.status !== 0) {
    const combined = `${up.stderr || ''}\n${up.stdout || ''}`
    if (combined.includes('port is already allocated') && combined.includes('5432')) {
      throw new Error(
        'Postgres port conflict on 5432. Tracelyt uses host port 5433 by default (see TRACELYT_POSTGRES_PORT in .env). Retry after `pnpm dev:owner`.',
      )
    }
    if (combined.includes('port is already allocated')) {
      throw new Error(
        `Docker could not bind Postgres port ${PG_PORT}. Set TRACELYT_POSTGRES_PORT in .env to a free port and update DATABASE_URL / HQ_DATABASE_URL to match.`,
      )
    }
    process.stderr.write(up.stderr || '')
    process.stdout.write(up.stdout || '')
    throw new Error('docker compose up -d failed')
  }
  await waitHealthy()
}

function spawnProc(label, command, args, env) {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const prefix = `[${label}] `
  prefixStream(child.stdout, prefix, (line) => process.stdout.write(line))
  prefixStream(child.stderr, prefix, (line) => process.stderr.write(line))
  child.on('exit', (code) => {
    if (code) console.error(`${prefix}exited ${code}`)
  })
  return child
}

function shutdown(children) {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM')
  }
}

function dbName(slug) {
  const name = `client_${slug.replaceAll('-', '_')}`
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Invalid database name ${name}`)
  return name
}

function nextPorts(state) {
  const usedApi = new Set([4000, 4100, ...Object.values(state).map((row) => row.apiPort)])
  const usedUi = new Set([3000, 3100, ...Object.values(state).map((row) => row.uiPort)])
  let apiPort = 4001
  let uiPort = 3001
  while (usedApi.has(apiPort)) apiPort += 1
  while (usedUi.has(uiPort)) uiPort += 1
  return { apiPort, uiPort }
}

function hashKey(raw) {
  return createHash('sha256').update(raw).digest('hex')
}

function generateKey() {
  return `tl_${randomBytes(24).toString('base64url')}`
}

async function withPool(url, fn) {
  const pool = new Pool({ connectionString: url })
  try {
    return await fn(pool)
  } finally {
    await pool.end()
  }
}

async function ensureDatabase(name) {
  await withPool(ADMIN_DB, async (pool) => {
    try {
      await pool.query(`CREATE DATABASE ${name}`)
    } catch (error) {
      if (error.code !== '42P04') throw error
    }
  })
}

async function attachKey(databaseUrl, raw) {
  await withPool(databaseUrl, async (pool) => {
    await pool.query(
      `INSERT INTO api_keys (project_id, key_hash, prefix)
       VALUES ($1, $2, $3)
       ON CONFLICT (key_hash) DO NOTHING`,
      [DEV_PROJECT_ID, hashKey(raw), raw.slice(0, 12)],
    )
  })
}

async function loadHqClient(slug) {
  return withPool(HQ_DB, async (pool) => {
    const result = await pool.query(
      'SELECT slug, domain, owner_email, name FROM clients WHERE slug = $1',
      [slug],
    )
    return result.rows[0] ?? null
  })
}

async function owner() {
  await ensureDocker()
  run('pnpm', ['--filter', 'tracelyt-backend', 'migrate'])
  run('pnpm', ['--filter', 'tracelyt-hq', 'migrate'])
  run('pnpm', ['--filter', 'tracelyt-backend', 'seed'])

  const children = [
    spawnProc('api', 'pnpm', ['--filter', 'tracelyt-backend', 'dev'], { PORT: '4000' }),
    spawnProc('ui', 'pnpm', ['--filter', 'tracelyt-frontend', 'dev', '--port', '3000'], {}),
    spawnProc('hq', 'pnpm', ['--filter', 'tracelyt-hq', 'dev'], {}),
    spawnProc('hq-ui', 'pnpm', ['--filter', 'tracelyt-hq-web', 'dev'], {}),
  ]

  console.log(`
Owner stack
  APM     http://localhost:3000  (owner@localhost / devpassword)
  HQ      http://localhost:3100  (${process.env.HQ_OWNER_EMAIL || 'HQ_OWNER_EMAIL'} / HQ_OWNER_PASSWORD)
  Sample  pnpm --filter @tracelyt/sdk sample
Ctrl+C stops everything.
`)

  const stop = () => {
    shutdown(children)
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

async function client(slug) {
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error('Usage: pnpm client <slug>   e.g. pnpm client siddesh')
  }
  await ensureDocker()
  const hq = await loadHqClient(slug).catch(() => null)
  if (!hq) {
    console.warn(
      `No HQ row for "${slug}". Starting anyway if the database exists. Add the client in HQ first for Stripe/owner email.`,
    )
  }

  const database = dbName(slug)
  await ensureDatabase(database)
  const databaseUrl = postgresUrl(database)
  const ownerEmail = hq?.owner_email || process.env.INSTANCE_OWNER_EMAIL || `${slug}@localhost`
  const ownerPassword = process.env.INSTANCE_OWNER_PASSWORD || 'devpassword'

  run('pnpm', ['--filter', 'tracelyt-backend', 'migrate'], {
    DATABASE_URL: databaseUrl,
    CLICKHOUSE_DATABASE: database,
  })
  run('pnpm', ['--filter', 'tracelyt-backend', 'seed'], {
    DATABASE_URL: databaseUrl,
    CLICKHOUSE_DATABASE: database,
    INSTANCE_ORG_NAME: hq?.name || slug,
    INSTANCE_OWNER_EMAIL: ownerEmail,
    INSTANCE_OWNER_PASSWORD: ownerPassword,
    TRACELYT_SKIP_FRONTEND_ENV: '1',
  })

  const state = loadState()
  if (!state[slug]) {
    state[slug] = { ...nextPorts(state), apiKey: generateKey() }
  }
  if (!state[slug].apiKey) state[slug].apiKey = generateKey()
  saveState(state)
  await attachKey(databaseUrl, state[slug].apiKey)

  const { apiPort, uiPort, apiKey } = state[slug]
  const children = [
    spawnProc(`${slug}-api`, 'pnpm', ['--filter', 'tracelyt-backend', 'dev'], {
      DATABASE_URL: databaseUrl,
      CLICKHOUSE_DATABASE: database,
      PORT: String(apiPort),
      INSTANCE_ORG_NAME: hq?.name || slug,
    }),
    spawnProc(`${slug}-ui`, 'pnpm', ['--filter', 'tracelyt-frontend', 'dev', '--port', String(uiPort)], {
      TRACELYT_API_URL: `http://localhost:${apiPort}`,
      TRACELYT_PROJECT_ID: DEV_PROJECT_ID,
      TRACELYT_API_KEY: apiKey,
      NEXT_PUBLIC_API_URL: `http://localhost:${apiPort}`,
      NEXT_PUBLIC_PROJECT_ID: DEV_PROJECT_ID,
    }),
  ]

  console.log(`
Client "${slug}"
  Dashboard  http://localhost:${uiPort}
  Ingest     http://localhost:${apiPort}/api/v1/events
  Login      ${ownerEmail}  /  ${ownerPassword}  (only if this instance was just seeded)
  Sample     pnpm sample ${slug}

API key is saved in var/local-instances.json (gitignored). Ctrl+C stops this client only.
`)

  const stop = () => {
    shutdown(children)
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

async function sample(slug) {
  const state = loadState()
  const row = state[slug]
  if (!row) throw new Error(`Unknown client "${slug}". Start it once with: pnpm client ${slug}`)
  run('pnpm', ['--filter', '@tracelyt/sdk', 'sample'], {
    TRACELYT_API_URL: `http://localhost:${row.apiPort}`,
    TRACELYT_API_KEY: row.apiKey,
  })
}

const [, , command, arg] = process.argv
try {
  if (command === 'owner') await owner()
  else if (command === 'client') await client(arg)
  else if (command === 'sample') await sample(arg)
  else {
    console.error('Usage:\n  pnpm start          (owner APM + HQ)\n  pnpm dev:owner\n  pnpm client <slug>\n  pnpm sample <slug>')
    process.exit(1)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
