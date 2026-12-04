import { config as loadEnv } from 'dotenv'
import path from 'node:path'

loadEnv({ path: path.join(__dirname, '..', '..', '.env') })
loadEnv({ path: path.join(__dirname, '..', '.env') })
import { HqPostgres } from './db'

async function main() {
  const db = new HqPostgres()
  await db.ensureDatabase()
  await db.migrate()
  await db.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
