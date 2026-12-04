import { randomUUID } from 'node:crypto'
import { PLAN_CATALOG, planLicenseEnv } from './plans'
import { generateHqToken, generateIngestKey, generateOwnerPassword } from './tokens'
import type {
  ClientRecord,
  ClientStore,
  Cluster,
  CreateClientInput,
  OneTimeSecrets,
  StripeBilling,
  UsageClient,
} from './types'
import { namespaceFor } from './validate'

const DEV_PROJECT_ID = '00000000-0000-4000-8000-000000000002'

export interface ProvisionDeps {
  store: ClientStore
  stripe: StripeBilling
  cluster: Cluster
  usage: UsageClient
  now?: () => Date
  healthTimeoutMs?: number
}

export async function provisionClient(
  input: CreateClientInput,
  deps: ProvisionDeps,
): Promise<{ client: ClientRecord; secrets?: OneTimeSecrets }> {
  const now = (deps.now ?? (() => new Date()))().toISOString()
  const existing = await deps.store.findBySlug(input.slug)
  let client = existing
  if (!client) {
    client = await deps.store.insert({
      id: randomUUID(),
      name: input.name,
      slug: input.slug,
      domain: input.domain,
      usageBaseUrl: `https://${input.domain}`,
      plan: input.plan,
      status: 'provisioning',
      ownerEmail: input.ownerEmail,
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      hqTokenHash: null,
      lastUsage: null,
      usageAt: null,
      ingestKeyLastShownAt: null,
      lastError: null,
      createdAt: now,
    })
  } else if (client.status !== 'failed') {
    return { client }
  } else {
    client = await deps.store.update(input.slug, { status: 'provisioning', lastError: null })
  }

  try {
    if (!client.stripeSubscriptionId) {
      const billed = await deps.stripe.createCustomerAndSubscription({
        name: input.name,
        email: input.ownerEmail,
        plan: input.plan,
      })
      client = await deps.store.update(input.slug, {
        stripeCustomerId: billed.customerId,
        stripeSubscriptionId: billed.subscriptionId,
      })
    }

    const hq = generateHqToken()
    const ingest = generateIngestKey()
    const ownerPassword = generateOwnerPassword()
    const license = planLicenseEnv(input.plan, input.name)
    const namespace = namespaceFor(input.slug)

    await deps.cluster.applyClient({
      SLUG: input.slug,
      NAMESPACE: namespace,
      DOMAIN: input.domain,
      OWNER_EMAIL: input.ownerEmail,
      OWNER_PASSWORD: ownerPassword,
      HQ_USAGE_TOKEN: hq.raw,
      INGEST_KEY: ingest.raw,
      ...license,
    })

    const healthy = await deps.cluster.waitHealthy(client.usageBaseUrl, deps.healthTimeoutMs ?? 300_000)
    if (!healthy) {
      throw new Error('Instance health check timed out')
    }
    const jobOk = await deps.cluster.waitJob(namespace, deps.healthTimeoutMs ?? 300_000)
    if (!jobOk) {
      throw new Error('Migrate/seed job failed')
    }

    let usage = null
    try {
      usage = await deps.usage.fetchUsage(client.usageBaseUrl, hq.raw)
    } catch {
      usage = null
    }

    client = await deps.store.update(input.slug, {
      status: 'active',
      hqTokenHash: hq.hash,
      lastUsage: usage,
      usageAt: usage ? now : null,
      ingestKeyLastShownAt: now,
      lastError: null,
    })

    return {
      client,
      secrets: {
        ingestUrl: `${client.usageBaseUrl}/api/v1/events`,
        projectId: DEV_PROJECT_ID,
        ingestKey: ingest.raw,
        hqToken: hq.raw,
        ownerPassword,
      },
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Provision failed'
    if (client.stripeSubscriptionId) {
      await deps.stripe.cancelSubscription(client.stripeSubscriptionId).catch(() => undefined)
    }
    client = await deps.store.update(input.slug, { status: 'failed', lastError: message })
    return { client }
  }
}

export function stripeStatusFrom(status: string | undefined): 'ok' | 'past_due' | 'none' {
  if (!status) return 'none'
  if (status === 'past_due' || status === 'unpaid') return 'past_due'
  return 'ok'
}

export function entitlementsFor(client: ClientRecord) {
  return PLAN_CATALOG[client.plan]
}
