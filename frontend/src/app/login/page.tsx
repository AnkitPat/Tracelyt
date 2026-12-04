'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('owner@localhost')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    const body = await response.json()
    if (!response.ok) {
      setError(body.error ?? 'Login failed')
      return
    }
    router.push('/settings')
    router.refresh()
  }

  return (
    <div className="card" style={{ maxWidth: 420 }}>
      <div className="card-title">Sign in to this instance</div>
      <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.75rem' }}>
        <label className="muted">
          Email
          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            type="email"
            required
            style={{ display: 'block', width: '100%', marginTop: 4, padding: '0.5rem', borderRadius: 8, border: '1px solid var(--line)' }}
          />
        </label>
        <label className="muted">
          Password
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            required
            style={{ display: 'block', width: '100%', marginTop: 4, padding: '0.5rem', borderRadius: 8, border: '1px solid var(--line)' }}
          />
        </label>
        {error && <div className="error-banner">{error}</div>}
        <button type="submit" className="tab active" style={{ borderRadius: 8, border: 0 }}>
          Sign in
        </button>
      </form>
      <p className="muted" style={{ marginTop: '1rem' }}>
        Local seed owner is <code>owner@localhost</code> / <code>devpassword</code> unless you set <code>INSTANCE_OWNER_*</code>.
      </p>
    </div>
  )
}
