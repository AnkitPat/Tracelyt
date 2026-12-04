import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { backendConfig } from '../../_backend'

export const dynamic = 'force-dynamic'

export async function POST() {
  const { apiUrl } = backendConfig()
  const token = (await cookies()).get('tracelyt_session')?.value
  if (token) {
    await fetch(`${apiUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    }).catch(() => undefined)
  }
  const next = NextResponse.json({ ok: true })
  next.cookies.set('tracelyt_session', '', { httpOnly: true, path: '/', maxAge: 0 })
  return next
}
