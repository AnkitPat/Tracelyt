import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { TracelytClient } from '../src/client'

function loadEnv(file: string) {
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const separator = trimmed.indexOf('=')
    if (separator === -1) continue
    const key = trimmed.slice(0, separator)
    if (!process.env[key]) process.env[key] = trimmed.slice(separator + 1)
  }
}

loadEnv(path.join(__dirname, '../../frontend/.env.local'))

async function send(serviceName: string, records: Array<Parameters<TracelytClient['record']>[0]>) {
  const apiKey = process.env.TRACELYT_API_KEY
  if (!apiKey) {
    throw new Error('TRACELYT_API_KEY is missing. Run pnpm seed from the repository root.')
  }
  const client = new TracelytClient({
    endpoint: process.env.TRACELYT_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000',
    apiKey,
    serviceName,
    flushIntervalMs: 0,
    flushSize: 20,
  })
  for (const record of records) {
    client.record(record)
  }
  await client.flush()
  client.stop()
  return records.length
}

async function main() {
  const graphql = await send('eurocampings-graphql', [
    {
      operationName: 'SearchCampsites',
      operationType: 'query',
      durationMs: 2800,
      httpStatus: 200,
      graphqlErrorCount: 1,
      networkError: false,
      errorMessage: 'Availability timeout',
    },
    {
      operationName: 'SearchCampsites',
      operationType: 'query',
      durationMs: 420,
      httpStatus: 200,
      graphqlErrorCount: 0,
      networkError: false,
    },
    {
      operationName: 'SearchCampsites',
      operationType: 'query',
      durationMs: 350,
      httpStatus: 200,
      graphqlErrorCount: 0,
      networkError: false,
    },
    {
      operationName: 'GetCampingDetails',
      operationType: 'query',
      durationMs: 1200,
      httpStatus: 200,
      graphqlErrorCount: 0,
      networkError: false,
    },
    {
      operationName: 'GetNavigation',
      operationType: 'query',
      durationMs: 120,
      httpStatus: 200,
      graphqlErrorCount: 0,
      networkError: false,
    },
    {
      operationName: 'GetNavigation',
      operationType: 'mutation',
      durationMs: 1200,
      httpStatus: 200,
      graphqlErrorCount: 0,
      networkError: true,
    },
  ])
  const availability = await send('availability-service', [
    {
      operationName: 'GetAvailability',
      operationType: 'query',
      durationMs: 800,
      httpStatus: 200,
      graphqlErrorCount: 0,
      networkError: false,
    },
  ])
  console.log(`Sent ${graphql + availability} API events to ${process.env.TRACELYT_API_URL || 'http://localhost:4000'}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
