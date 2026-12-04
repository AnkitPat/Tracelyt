'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('you@tracelyt.io')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    const body = await response.json()
    if (!response.ok) {
      setError(body.error ?? 'Login failed')
      return
    }
    router.push('/')
    router.refresh()
  }

  return (
    <div className="card" style={{ maxWidth: 420 }}>
      <h1>Sign in to HQ</h1>
      <form onSubmit={onSubmit}>
        <label className="muted">Email</label>
        <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" required />
        <label className="muted">Password</label>
        <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" required />
        {error && <p className="error">{error}</p>}
        <button type="submit">Sign in</button>
      </form>
    </div>
  )
}
