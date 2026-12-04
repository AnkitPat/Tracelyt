import { NextResponse } from 'next/server'
import { backendConfig } from '../../_backend'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const { apiUrl } = backendConfig()
  const body = await request.json()
  try {
    const response = await fetch(`${apiUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await response.json()
    if (!response.ok) {
      return NextResponse.json(json, { status: response.status })
    }
    const next = NextResponse.json({ user: json.user })
    next.cookies.set('tracelyt_session', json.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    })
    return next
  } catch {
    return NextResponse.json({ error: 'Failed to reach the Tracelyt backend.' }, { status: 502 })
  }
}
