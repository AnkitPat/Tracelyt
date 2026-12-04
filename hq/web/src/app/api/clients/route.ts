import { hqFetch } from '../_hq'

export async function GET() {
  return hqFetch('/api/clients')
}

export async function POST(request: Request) {
  const body = await request.json()
  return hqFetch('/api/clients', { method: 'POST', body: JSON.stringify(body) })
}
