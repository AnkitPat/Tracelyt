import { NextResponse } from 'next/server'

const DEFAULT_PROJECT_ID = '00000000-0000-4000-8000-000000000002'

export function backendConfig() {
  const apiUrl = process.env.TRACELYT_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'
  const projectId = process.env.TRACELYT_PROJECT_ID || process.env.NEXT_PUBLIC_PROJECT_ID || DEFAULT_PROJECT_ID
  const apiKey = process.env.TRACELYT_API_KEY
  return { apiUrl, projectId, apiKey }
}

export async function proxyBackend(path: string) {
  const { apiUrl, apiKey } = backendConfig()
  if (!apiKey) {
    return NextResponse.json(
      { error: 'TRACELYT_API_KEY is not set. Run pnpm seed from the repository root.' },
      { status: 500 },
    )
  }
  try {
    const response = await fetch(`${apiUrl}${path}`, {
      headers: { authorization: `Bearer ${apiKey}` },
      cache: 'no-store',
    })
    const body = await response.json()
    return NextResponse.json(body, { status: response.status })
  } catch {
    return NextResponse.json(
      { error: 'Failed to reach the Tracelyt backend. Ensure it is running on port 4000.' },
      { status: 502 },
    )
  }
}

export function metricsQuery(request: Request) {
  const url = new URL(request.url)
  const window = url.searchParams.get('window') ?? '5m'
  const serviceName = url.searchParams.get('serviceName')
  const source = url.searchParams.get('source')
  const params = new URLSearchParams({ window })
  if (serviceName) params.set('serviceName', serviceName)
  if (source) params.set('source', source)
  return params.toString()
}
