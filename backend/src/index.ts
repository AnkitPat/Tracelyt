import 'dotenv/config'
import { initTracing } from './tracing'
import { buildApp } from './app'
import { clickhouseClient } from './db/clickhouse'
import { pgClient } from './db/postgres'
import { hashApiKey } from './keys'
import { loadLicenseFromEnv, MinuteLimiter } from './license'
import { timingSafeEqual } from 'node:crypto'
import { migrate } from './migrate'

initTracing('tracelyt-backend')

async function start() {
  const license = loadLicenseFromEnv()
  await migrate()
  await clickhouseClient.applyRetention(license.retentionDays)
  await pgClient.connect()

  const minute = new MinuteLimiter()
  const app = buildApp({
    findActiveKey: (apiKey) => pgClient.findActiveKey(apiKey),
    async findHqToken(token) {
      const expected = process.env.HQ_USAGE_TOKEN
      if (!expected || !token.startsWith('hq_')) return false
      const left = Buffer.from(hashApiKey(token))
      const right = Buffer.from(hashApiKey(expected))
      if (left.length !== right.length) return false
      return timingSafeEqual(left, right)
    },
    insertEvents: (events) => clickhouseClient.insertEvents(events),
    queryMetrics: (scope, query) => clickhouseClient.queryMetrics(scope, query),
    queryOperationEvents: (scope, operationName, query) =>
      clickhouseClient.queryOperationEvents(scope, operationName, query),
    queryServices: (scope, query) => clickhouseClient.queryServices(scope, query),
    quota: {
      license,
      countEventsThisMonth: () => clickhouseClient.countEventsThisMonth(),
      takeMinute: (count) => minute.take(count, license.eventsPerMinute),
      countProjects: () => pgClient.countProjects(),
      createProject: (input) => pgClient.createProject(input),
    },
    identity: {
      login: (email, password) => pgClient.login(email, password),
      findSession: (token) => pgClient.findSession(token),
      logout: (token) => pgClient.logout(token),
      listUsers: (organizationId) => pgClient.listUsers(organizationId),
      countSeats: (organizationId) => pgClient.countSeats(organizationId),
      inviteUser: (input) => pgClient.inviteUser(input),
    },
  }, { logger: true })

  const port = Number(process.env.PORT) || 4000
  await app.listen({ port, host: '0.0.0.0' })
  console.log(`Tracelyt backend running on http://localhost:${port} (${license.planName} plan)`)
}

start().catch((error) => {
  console.error(error)
  process.exit(1)
})
