import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

export const HQ_API = process.env.HQ_API_URL || 'http://localhost:4100'

export async function hqFetch(path: string, init?: RequestInit) {
  const token = (await cookies()).get('tracelyt_hq')?.value
  try {
    const headers: Record<string, string> = {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    }
    if (init?.body) headers['content-type'] = 'application/json'
    const response = await fetch(`${HQ_API}${path}`, {
      ...init,
      headers: { ...headers, ...(init?.headers ?? {}) },
      cache: 'no-store',
    })
    const body = await response.json().catch(() => ({}))
    return NextResponse.json(body, { status: response.status })
  } catch {
    return NextResponse.json({ error: 'HQ API is not reachable on port 4100.' }, { status: 502 })
  }
}
