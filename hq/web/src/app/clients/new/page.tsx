'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'

export default function NewClientPage() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [domain, setDomain] = useState('')
  const [plan, setPlan] = useState('starter')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [secrets, setSecrets] = useState<Record<string, string> | null>(null)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const response = await fetch('/api/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, slug, domain, plan, ownerEmail }),
    })
    const body = await response.json()
    setBusy(false)
    if (!response.ok) {
      setError(body.error ?? 'Provision failed')
      return
    }
    if (body.secrets) setSecrets(body.secrets)
    else router.push(`/clients/${body.client.slug}`)
  }

  return (
    <div className="card" style={{ maxWidth: 520 }}>
      <h1>Add client</h1>
      <p className="muted">Creates Stripe billing and Kubernetes namespace client-&lt;slug&gt;.</p>
      <form onSubmit={onSubmit}>
        <label className="muted">Company name</label>
        <input value={name} onChange={(event) => setName(event.target.value)} required />
        <label className="muted">Slug</label>
        <input value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="acme" required />
        <label className="muted">Domain</label>
        <input value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="acme.localhost" required />
        <label className="muted">Plan</label>
        <select value={plan} onChange={(event) => setPlan(event.target.value)}>
          <option value="starter">starter</option>
          <option value="growth">growth</option>
          <option value="enterprise">enterprise</option>
        </select>
        <label className="muted">Owner email</label>
        <input value={ownerEmail} onChange={(event) => setOwnerEmail(event.target.value)} required />
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Provisioning…' : 'Add client'}</button>
      </form>
      {secrets && (
        <div className="secrets" style={{ marginTop: '1rem' }}>
          {`Shown once:\ningest: ${secrets.ingestUrl}\nproject: ${secrets.projectId}\nkey: ${secrets.ingestKey}\nowner password: ${secrets.ownerPassword}`}
          <p>
            <button type="button" onClick={() => router.push(`/clients/${slug}`)}>Open client</button>
          </p>
        </div>
      )}
    </div>
  )
}
