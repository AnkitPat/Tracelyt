import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { backendConfig } from '../_backend'

export const dynamic = 'force-dynamic'

async function sessionFetch(path: string, init?: RequestInit) {
  const { apiUrl } = backendConfig()
  const token = (await cookies()).get('tracelyt_session')?.value
  if (!token) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  }
  try {
    const response = await fetch(`${apiUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        ...(init?.headers ?? {}),
      },
      cache: 'no-store',
    })
    const body = await response.json()
    return NextResponse.json(body, { status: response.status })
  } catch {
    return NextResponse.json({ error: 'Failed to reach the Tracelyt backend.' }, { status: 502 })
  }
}

export async function GET() {
  return sessionFetch('/api/v1/users')
}

export async function POST(request: Request) {
  const body = await request.json()
  return sessionFetch('/api/v1/users', { method: 'POST', body: JSON.stringify(body) })
}
