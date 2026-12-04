import cors from '@fastify/cors'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { EVENT_SOURCES, type EventSource } from '@tracelyt/sdk'
import { validateBatch } from './events/validate'
import type {
  AppDeps,
  MemberRole,
  MetricsQuery,
  ProjectScope,
  SessionUser,
  UsageResponse,
} from './types'
import { parseWindow } from './windows'

const ROLES = new Set<MemberRole>(['owner', 'admin', 'analyst', 'viewer'])

async function authenticateKey(
  deps: AppDeps,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<ProjectScope | null> {
  const header = request.headers.authorization
  const match = typeof header === 'string' ? /^Bearer\s+(\S+)$/i.exec(header) : null
  if (!match || match[1].length > 200) {
    await reply.code(401).send({ error: 'Missing or invalid API key' })
    return null
  }
  const scope = await deps.findActiveKey(match[1])
  if (!scope) {
    await reply.code(401).send({ error: 'Missing or invalid API key' })
    return null
  }
  return scope
}

async function authenticateSession(
  deps: AppDeps,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<SessionUser | null> {
  if (!deps.identity) {
    await reply.code(501).send({ error: 'Identity is not configured on this instance' })
    return null
  }
  const header = request.headers.authorization
  const match = typeof header === 'string' ? /^Bearer\s+(\S+)$/i.exec(header) : null
  if (!match || !match[1].startsWith('sess_')) {
    await reply.code(401).send({ error: 'Missing or invalid session' })
    return null
  }
  const user = await deps.identity.findSession(match[1])
  if (!user) {
    await reply.code(401).send({ error: 'Missing or invalid session' })
    return null
  }
  return user
}

function parseMetricsQuery(
  query: { window?: string; serviceName?: string; source?: string },
): { ok: true; query: MetricsQuery } | { ok: false; message: string } {
  const window = parseWindow(query.window)
  if (!window) {
    return { ok: false, message: 'window must be 5m, 15m, or 1h' }
  }
  const parsed: MetricsQuery = { window }
  if (query.serviceName) parsed.serviceName = query.serviceName
  if (query.source) {
    if (!(EVENT_SOURCES as readonly string[]).includes(query.source)) {
      return { ok: false, message: 'source must be apollo-client or http-server' }
    }
    parsed.source = query.source as EventSource
  }
  return { ok: true, query: parsed }
}

function secondsUntilNextMonth(now = new Date()): number {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  return Math.max(60, Math.ceil((next.getTime() - now.getTime()) / 1000))
}

export function buildApp(deps: AppDeps, options?: { logger?: boolean }) {
  const app = Fastify({ logger: options?.logger ?? false })
  app.register(cors, { origin: true })

  app.setErrorHandler((error, request, reply) => {
    request.log.error(error)
    void reply.code(500).send({ error: 'Internal server error' })
  })

  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'tracelyt-backend',
    timestamp: new Date().toISOString(),
  }))

  app.post('/api/v1/events', async (request, reply) => {
    const scope = await authenticateKey(deps, request, reply)
    if (!scope) return

    const parsed = validateBatch(request.body)
    if (!parsed.ok) {
      return reply.code(400).send({
        error: 'Invalid event',
        index: parsed.index,
        message: parsed.message,
      })
    }

    if (deps.quota) {
      const { license } = deps.quota
      if (!deps.quota.takeMinute(parsed.events.length)) {
        return reply.code(429).send({
          error: 'Peak ingest rate exceeded',
          retryAfter: 60,
        })
      }
      const used = await deps.quota.countEventsThisMonth()
      if (used + parsed.events.length > license.monthlyEvents) {
        return reply.code(429).send({
          error: 'Monthly event budget exceeded',
          retryAfter: secondsUntilNextMonth(),
        })
      }
    }

    await deps.insertEvents(parsed.events.map((event) => ({
      ...event,
      organizationId: scope.organizationId,
      projectId: scope.projectId,
    })))
    return reply.code(202).send({ accepted: parsed.events.length })
  })

  app.get('/api/v1/projects/:projectId/metrics', async (request, reply) => {
    const scope = await authenticateKey(deps, request, reply)
    if (!scope) return

    const { projectId } = request.params as { projectId: string }
    const parsed = parseMetricsQuery(request.query as { window?: string; serviceName?: string; source?: string })
    if (!parsed.ok) {
      return reply.code(400).send({ error: parsed.message })
    }
    if (projectId !== scope.projectId) {
      return reply.code(403).send({ error: 'API key does not belong to this project' })
    }
    return deps.queryMetrics(scope, parsed.query)
  })

  app.get('/api/v1/projects/:projectId/operations/:operationName/events', async (request, reply) => {
    const scope = await authenticateKey(deps, request, reply)
    if (!scope) return

    const { projectId, operationName } = request.params as { projectId: string; operationName: string }
    const parsed = parseMetricsQuery(request.query as { window?: string; serviceName?: string; source?: string })
    if (!parsed.ok) {
      return reply.code(400).send({ error: parsed.message })
    }
    if (projectId !== scope.projectId) {
      return reply.code(403).send({ error: 'API key does not belong to this project' })
    }
    return deps.queryOperationEvents(scope, operationName, parsed.query)
  })

  app.get('/api/v1/projects/:projectId/services', async (request, reply) => {
    const scope = await authenticateKey(deps, request, reply)
    if (!scope) return

    const { projectId } = request.params as { projectId: string }
    const parsed = parseMetricsQuery(request.query as { window?: string; serviceName?: string; source?: string })
    if (!parsed.ok) {
      return reply.code(400).send({ error: parsed.message })
    }
    if (projectId !== scope.projectId) {
      return reply.code(403).send({ error: 'API key does not belong to this project' })
    }
    return deps.queryServices(scope, parsed.query)
  })

  app.get('/api/v1/instance/usage', async (request, reply) => {
    const header = request.headers.authorization
    const match = typeof header === 'string' ? /^Bearer\s+(\S+)$/i.exec(header) : null
    const token = match?.[1]
    let organizationId: string | undefined
    if (token?.startsWith('hq_')) {
      const ok = deps.findHqToken ? await deps.findHqToken(token) : false
      if (!ok) {
        return reply.code(401).send({ error: 'Missing or invalid API key' })
      }
    } else {
      const key = await authenticateKey(deps, request, reply)
      if (!key) return
      organizationId = key.organizationId
    }
    if (!deps.quota) {
      return reply.code(501).send({ error: 'License quotas are not configured on this instance' })
    }
    const [eventsThisMonth, projects, seats] = await Promise.all([
      deps.quota.countEventsThisMonth(),
      deps.quota.countProjects(),
      deps.identity
        ? deps.identity.countSeats(organizationId ?? '')
        : Promise.resolve(0),
    ])
    const { license } = deps.quota
    const ingestPaused = eventsThisMonth >= license.monthlyEvents
    const usage: UsageResponse = {
      planName: license.planName,
      productName: license.productName,
      orgName: license.orgName,
      eventsThisMonth,
      monthlyEvents: license.monthlyEvents,
      eventsPerMinute: license.eventsPerMinute,
      projects,
      maxProjects: license.maxProjects,
      seats,
      seatLimit: license.seats,
      retentionDays: license.retentionDays,
      ingestPaused,
      warning: !ingestPaused && eventsThisMonth / license.monthlyEvents >= 0.8,
    }
    return usage
  })

  app.post('/api/v1/projects', async (request, reply) => {
    const user = await authenticateSession(deps, request, reply)
    if (!user) return
    if (user.role !== 'owner' && user.role !== 'admin') {
      return reply.code(403).send({ error: 'Only owners and admins can create projects' })
    }
    if (!deps.quota) {
      return reply.code(501).send({ error: 'License quotas are not configured on this instance' })
    }
    const body = (request.body ?? {}) as { name?: string; slug?: string }
    if (!body.name?.trim() || !body.slug?.trim()) {
      return reply.code(400).send({ error: 'name and slug are required' })
    }
    const count = await deps.quota.countProjects()
    if (count >= deps.quota.license.maxProjects) {
      return reply.code(403).send({ error: 'Project limit reached for this plan' })
    }
    const created = await deps.quota.createProject({
      organizationId: user.organizationId,
      name: body.name.trim(),
      slug: body.slug.trim(),
    })
    if (!created.ok) {
      return reply.code(409).send({ error: 'A project with this slug already exists' })
    }
    return reply.code(201).send({ id: created.id })
  })

  app.post('/api/v1/auth/login', async (request, reply) => {
    if (!deps.identity) {
      return reply.code(501).send({ error: 'Identity is not configured on this instance' })
    }
    const body = (request.body ?? {}) as { email?: string; password?: string }
    if (!body.email || !body.password) {
      return reply.code(400).send({ error: 'email and password are required' })
    }
    const result = await deps.identity.login(body.email, body.password)
    if (!result) {
      return reply.code(401).send({ error: 'Invalid email or password' })
    }
    return result
  })

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const user = await authenticateSession(deps, request, reply)
    if (!user) return
    const header = request.headers.authorization as string
    const token = header.replace(/^Bearer\s+/i, '')
    await deps.identity!.logout(token)
    return { ok: true }
  })

  app.get('/api/v1/users', async (request, reply) => {
    const user = await authenticateSession(deps, request, reply)
    if (!user) return
    return { users: await deps.identity!.listUsers(user.organizationId) }
  })

  app.post('/api/v1/users', async (request, reply) => {
    const actor = await authenticateSession(deps, request, reply)
    if (!actor) return
    if (actor.role !== 'owner' && actor.role !== 'admin') {
      return reply.code(403).send({ error: 'Only owners and admins can invite users' })
    }
    if (!deps.quota) {
      return reply.code(501).send({ error: 'License quotas are not configured on this instance' })
    }
    const body = (request.body ?? {}) as {
      email?: string
      name?: string
      password?: string
      role?: string
    }
    if (!body.email || !body.name || !body.password || !body.role || !ROLES.has(body.role as MemberRole)) {
      return reply.code(400).send({ error: 'email, name, password, and role are required' })
    }
    if (body.role === 'owner' && actor.role !== 'owner') {
      return reply.code(403).send({ error: 'Only an owner can invite another owner' })
    }
    const seats = await deps.identity!.countSeats(actor.organizationId)
    if (seats >= deps.quota.license.seats) {
      return reply.code(403).send({ error: 'Seat limit reached for this plan' })
    }
    const invited = await deps.identity!.inviteUser({
      organizationId: actor.organizationId,
      email: body.email,
      name: body.name,
      password: body.password,
      role: body.role as MemberRole,
    })
    if (!invited.ok) {
      const status = invited.error === 'exists' ? 409 : 403
      return reply.code(status).send({ error: invited.error === 'exists' ? 'User already exists' : 'Cannot invite' })
    }
    return reply.code(201).send({ user: invited.user })
  })

  return app
}
