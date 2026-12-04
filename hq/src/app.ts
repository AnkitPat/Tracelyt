import cors from '@fastify/cors'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { isPlanId } from './plans'
import { entitlementsFor, provisionClient } from './provision'
import { generateSessionToken } from './tokens'
import type { Cluster, ClientStore, StripeBilling, UsageClient } from './types'
import { namespaceFor, parseDomain, parseEmail, parseSlug } from './validate'

export interface HqDeps {
  ownerEmail: string
  ownerPassword: string
  store: ClientStore
  stripe: StripeBilling
  cluster: Cluster
  usage: UsageClient
  sessions?: Set<string>
}

function bearer(request: FastifyRequest): string | null {
  const header = request.headers.authorization
  const match = typeof header === 'string' ? /^Bearer\s+(\S+)$/i.exec(header) : null
  return match?.[1] ?? null
}

export function buildHqApp(deps: HqDeps) {
  const sessions = deps.sessions ?? new Set<string>()
  const app = Fastify({ logger: false })
  app.register(cors, { origin: true })
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (!body) {
      done(null, {})
      return
    }
    try {
      done(null, JSON.parse(String(body)))
    } catch (error) {
      done(error as Error)
    }
  })

  async function requireOperator(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    const token = bearer(request)
    if (!token || !sessions.has(token)) {
      await reply.code(401).send({ error: 'Not signed in' })
      return false
    }
    return true
  }

  app.get('/api/health', async () => ({ status: 'ok', service: 'tracelyt-hq' }))

  app.post('/api/login', async (request, reply) => {
    const body = (request.body ?? {}) as { email?: string; password?: string }
    if (body.email !== deps.ownerEmail || body.password !== deps.ownerPassword) {
      return reply.code(401).send({ error: 'Invalid email or password' })
    }
    const token = generateSessionToken()
    sessions.add(token)
    return { token }
  })

  app.post('/api/logout', async (request, reply) => {
    const token = bearer(request)
    if (token) sessions.delete(token)
    return { ok: true }
  })

  app.get('/api/clients', async (request, reply) => {
    if (!(await requireOperator(request, reply))) return
    const rows = await deps.store.list()
    const clients = await Promise.all(rows.map(async (row) => {
      const billing = row.stripeCustomerId
        ? await deps.stripe.collectionStatus(row.stripeCustomerId)
        : 'none'
      return {
        ...publicClient(row),
        stripeStatus: billing,
      }
    }))
    return { clients }
  })

  app.post('/api/clients', async (request, reply) => {
    if (!(await requireOperator(request, reply))) return
    const body = (request.body ?? {}) as {
      name?: string
      slug?: string
      domain?: string
      plan?: string
      ownerEmail?: string
    }
    const slug = body.slug ? parseSlug(body.slug) : null
    const domain = body.domain ? parseDomain(body.domain) : null
    const ownerEmail = body.ownerEmail ? parseEmail(body.ownerEmail) : null
    if (!body.name?.trim() || !slug || !domain || !ownerEmail || !body.plan || !isPlanId(body.plan)) {
      return reply.code(400).send({ error: 'name, slug, domain, plan, and ownerEmail are required' })
    }
    const existingSlug = await deps.store.findBySlug(slug)
    if (existingSlug && existingSlug.status !== 'failed') {
      return reply.code(409).send({ error: 'A client with this slug already exists' })
    }
    const existingDomain = await deps.store.findByDomain(domain)
    if (existingDomain && existingDomain.slug !== slug) {
      return reply.code(409).send({ error: 'A client with this domain already exists' })
    }
    const result = await provisionClient({
      name: body.name.trim(),
      slug,
      domain,
      plan: body.plan,
      ownerEmail,
    }, deps)
    const status = result.client.status === 'failed' ? 502 : 201
    return reply.code(status).send({
      client: publicClient(result.client),
      secrets: result.secrets,
    })
  })

  app.get('/api/clients/:slug', async (request, reply) => {
    if (!(await requireOperator(request, reply))) return
    const { slug } = request.params as { slug: string }
    const row = await deps.store.findBySlug(slug)
    if (!row) return reply.code(404).send({ error: 'Not found' })
    const billing = row.stripeCustomerId
      ? await deps.stripe.collectionStatus(row.stripeCustomerId)
      : 'none'
    return {
      client: publicClient(row),
      stripeStatus: billing,
      entitlements: entitlementsFor(row),
      namespace: namespaceFor(row.slug),
    }
  })

  app.get('/api/clients/:slug/invoices', async (request, reply) => {
    if (!(await requireOperator(request, reply))) return
    const { slug } = request.params as { slug: string }
    const row = await deps.store.findBySlug(slug)
    if (!row) return reply.code(404).send({ error: 'Not found' })
    if (!row.stripeCustomerId) return { invoices: [] }
    return { invoices: await deps.stripe.listInvoices(row.stripeCustomerId) }
  })

  app.post('/api/clients/:slug/refresh-usage', async (request, reply) => {
    if (!(await requireOperator(request, reply))) return
    const { slug } = request.params as { slug: string }
    const row = await deps.store.findBySlug(slug)
    if (!row) return reply.code(404).send({ error: 'Not found' })
    const hqToken = await deps.cluster.readHqToken(namespaceFor(slug))
    if (!hqToken) {
      return reply.code(409).send({ error: 'No HQ usage token in the client namespace' })
    }
    try {
      const snapshot = await deps.usage.fetchUsage(row.usageBaseUrl, hqToken)
      const client = await deps.store.update(slug, {
        lastUsage: snapshot,
        usageAt: new Date().toISOString(),
        lastError: null,
      })
      return { client: publicClient(client) }
    } catch (error) {
      return reply.code(502).send({
        error: error instanceof Error ? error.message : 'usage failed',
        client: publicClient(row),
      })
    }
  })

  app.post('/api/clients/:slug/suspend', async (request, reply) => {
    if (!(await requireOperator(request, reply))) return
    const { slug } = request.params as { slug: string }
    const row = await deps.store.findBySlug(slug)
    if (!row) return reply.code(404).send({ error: 'Not found' })
    await deps.cluster.scaleApp(namespaceFor(slug), 0)
    if (row.stripeSubscriptionId) await deps.stripe.pauseSubscription(row.stripeSubscriptionId)
    const client = await deps.store.update(slug, { status: 'suspended' })
    return { client: publicClient(client) }
  })

  app.post('/api/clients/:slug/resume', async (request, reply) => {
    if (!(await requireOperator(request, reply))) return
    const { slug } = request.params as { slug: string }
    const row = await deps.store.findBySlug(slug)
    if (!row) return reply.code(404).send({ error: 'Not found' })
    await deps.cluster.scaleApp(namespaceFor(slug), 1)
    if (row.stripeSubscriptionId) await deps.stripe.resumeSubscription(row.stripeSubscriptionId)
    const client = await deps.store.update(slug, { status: 'active' })
    return { client: publicClient(client) }
  })

  app.delete('/api/clients/:slug', async (request, reply) => {
    if (!(await requireOperator(request, reply))) return
    const { slug } = request.params as { slug: string }
    const row = await deps.store.findBySlug(slug)
    if (!row) return reply.code(404).send({ error: 'Not found' })
    await deps.cluster.deleteNamespace(namespaceFor(slug)).catch(() => undefined)
    if (row.stripeSubscriptionId) {
      await deps.stripe.cancelSubscription(row.stripeSubscriptionId).catch(() => undefined)
    }
    await deps.store.remove(slug)
    return { ok: true }
  })

  return app
}

function publicClient(row: import('./types').ClientRecord) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    domain: row.domain,
    usageBaseUrl: row.usageBaseUrl,
    plan: row.plan,
    status: row.status,
    ownerEmail: row.ownerEmail,
    namespace: namespaceFor(row.slug),
    lastUsage: row.lastUsage,
    usageAt: row.usageAt,
    lastError: row.lastError,
    createdAt: row.createdAt,
  }
}
