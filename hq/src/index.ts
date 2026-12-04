import { config as loadEnv } from 'dotenv'
import path from 'node:path'

loadEnv({ path: path.join(__dirname, '..', '..', '.env') })
loadEnv({ path: path.join(__dirname, '..', '.env') })
import { buildHqApp } from './app'
import { selectCluster } from './cluster'
import { HqPostgres } from './db'
import { liveStripe } from './stripe'
import { httpUsage } from './usage'

async function start() {
  const db = new HqPostgres()
  await db.ensureDatabase()
  await db.migrate()

  const stripe = process.env.STRIPE_SECRET_KEY
    ? liveStripe()
    : {
        async createCustomerAndSubscription() {
          throw new Error('STRIPE_SECRET_KEY is not set')
        },
        async cancelSubscription() {},
        async pauseSubscription() {},
        async resumeSubscription() {},
        async collectionStatus() {
          return 'none' as const
        },
        async listInvoices() {
          return []
        },
      }

  const { cluster, mode } = await selectCluster()
  const app = buildHqApp({
    ownerEmail: process.env.HQ_OWNER_EMAIL || 'you@tracelyt.io',
    ownerPassword: process.env.HQ_OWNER_PASSWORD || 'changeme',
    store: db,
    stripe,
    cluster,
    usage: httpUsage,
  })

  const port = Number(process.env.HQ_PORT) || 4100
  await app.listen({ port, host: '0.0.0.0' })
  console.log(`Tracelyt HQ API on http://localhost:${port} (provisioner: ${mode})`)
}

start().catch((error) => {
  console.error(error)
  process.exit(1)
})
