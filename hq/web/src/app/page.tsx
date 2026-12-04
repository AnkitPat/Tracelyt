'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'

interface ClientRow {
  name: string
  slug: string
  domain: string
  plan: string
  status: string
  stripeStatus: string
  lastUsage: { eventsThisMonth: number; monthlyEvents: number } | null
}

export default function ClientsPage() {
  const [clients, setClients] = useState<ClientRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/clients')
      .then(async (response) => {
        const body = await response.json()
        if (response.status === 401) {
          setError('Sign in first.')
          return
        }
        if (!response.ok) {
          setError(body.error ?? 'Failed to load clients')
          return
        }
        setClients(body.clients)
      })
      .catch(() => setError('Failed to load clients'))
  }, [])

  return (
    <>
      <h1>Clients</h1>
      {error && (
        <p className="error">
          {error} <Link href="/login">Login</Link>
        </p>
      )}
      {clients && (
        <div className="card">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Domain</th>
                <th>Plan</th>
                <th>Status</th>
                <th>Events</th>
                <th>Stripe</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {clients.map((client) => (
                <tr key={client.slug}>
                  <td>
                    <Link href={`/clients/${client.slug}`}>{client.name}</Link>
                  </td>
                  <td>{client.domain}</td>
                  <td>{client.plan}</td>
                  <td>{client.status}</td>
                  <td>
                    {client.lastUsage
                      ? `${client.lastUsage.eventsThisMonth.toLocaleString()} / ${client.lastUsage.monthlyEvents.toLocaleString()}`
                      : '—'}
                  </td>
                  <td>{client.stripeStatus}</td>
                  <td>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Delete ${client.name}?`)) return
                        const response = await fetch(`/api/clients/${client.slug}`, { method: 'DELETE' })
                        if (response.ok) {
                          setClients((current) => current?.filter((row) => row.slug !== client.slug) ?? [])
                        }
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {clients.length === 0 && <p className="muted">No clients yet. Add one to provision a namespace.</p>}
        </div>
      )}
    </>
  )
}
