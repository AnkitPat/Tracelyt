import { NextResponse } from 'next/server'
import { HQ_API } from '../_hq'

export async function POST(request: Request) {
  const payload = await request.json()
  try {
    const response = await fetch(`${HQ_API}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const json = await response.json()
    if (!response.ok) return NextResponse.json(json, { status: response.status })
    const next = NextResponse.json({ ok: true })
    next.cookies.set('tracelyt_hq', json.token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 7 })
    return next
  } catch {
    return NextResponse.json({ error: 'HQ API is not reachable on port 4100.' }, { status: 502 })
  }
}
