'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'

interface Detail {
  client: {
    name: string
    slug: string
    domain: string
    plan: string
    status: string
    ownerEmail: string
    namespace: string
    lastUsage: Record<string, number | boolean | string> | null
    usageAt: string | null
    lastError: string | null
  }
  stripeStatus: string
  entitlements: Record<string, number | string>
  namespace: string
}

interface Invoice {
  id: string
  amountDue: number
  currency: string
  status: string
  paid: boolean
  periodStart: string | null
  periodEnd: string | null
}

export default function ClientDetailPage() {
  const params = useParams<{ slug: string }>()
  const router = useRouter()
  const [detail, setDetail] = useState<Detail | null>(null)
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [error, setError] = useState<string | null>(null)

  async function load() {
    const [clientResponse, invoiceResponse] = await Promise.all([
      fetch(`/api/clients/${params.slug}`),
      fetch(`/api/clients/${params.slug}/invoices`),
    ])
    const clientBody = await clientResponse.json()
    if (!clientResponse.ok) {
      setError(clientBody.error ?? 'Failed to load')
      return
    }
    setDetail(clientBody)
    if (invoiceResponse.ok) {
      const invoiceBody = await invoiceResponse.json()
      setInvoices(invoiceBody.invoices ?? [])
    }
  }

  useEffect(() => {
    void load()
  }, [params.slug])

  async function action(path: string) {
    await fetch(`/api/clients/${params.slug}/${path}`, { method: 'POST' })
    await load()
  }

  if (error) return <p className="error">{error}</p>
  if (!detail) return <p className="muted">Loading…</p>
  const { client } = detail

  return (
    <>
      <h1>{client.name}</h1>
      <div className="card">
        <p><strong>Domain</strong> {client.domain}</p>
        <p><strong>Namespace</strong> {detail.namespace}</p>
        <p><strong>Plan</strong> {client.plan} · seats {detail.entitlements.seats} · {Number(detail.entitlements.monthlyEvents).toLocaleString()} events/mo</p>
        <p><strong>Status</strong> {client.status} · Stripe {detail.stripeStatus}</p>
        <p><strong>Owner</strong> {client.ownerEmail}</p>
        {client.lastUsage && (
          <p>
            <strong>Usage</strong> {String(client.lastUsage.eventsThisMonth)} / {String(client.lastUsage.monthlyEvents)} events
            {client.usageAt ? ` · as of ${client.usageAt}` : ''}
          </p>
        )}
        {client.lastError && <p className="error">{client.lastError}</p>}
        <p>
          <button type="button" onClick={() => void action('refresh-usage')}>Refresh usage</button>{' '}
          <button type="button" onClick={() => void action('suspend')}>Suspend</button>{' '}
          <button type="button" onClick={() => void action('resume')}>Resume</button>{' '}
          <button
            type="button"
            onClick={async () => {
              if (!window.confirm(`Delete ${client.name}? This cancels Stripe and removes namespace ${detail.namespace}.`)) return
              const response = await fetch(`/api/clients/${params.slug}`, { method: 'DELETE' })
              if (response.ok) router.push('/')
              else {
                const body = await response.json()
                setError(body.error ?? 'Delete failed')
              }
            }}
          >
            Delete client
          </button>
        </p>
      </div>
      <div className="card">
        <h2>Invoices</h2>
        {invoices.length === 0 && <p className="muted">No invoices yet.</p>}
        {invoices.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Id</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Period</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>{invoice.id}</td>
                  <td>{(invoice.amountDue / 100).toFixed(2)} {invoice.currency}</td>
                  <td>{invoice.status}{invoice.paid ? ' (paid)' : ''}</td>
                  <td>{invoice.periodStart} → {invoice.periodEnd}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}
