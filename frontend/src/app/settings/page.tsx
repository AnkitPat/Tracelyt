'use client'

import { FormEvent, useEffect, useState } from 'react'
import Link from 'next/link'

interface Usage {
  planName: string
  productName: string
  orgName: string
  eventsThisMonth: number
  monthlyEvents: number
  eventsPerMinute: number
  projects: number
  maxProjects: number
  seats: number
  seatLimit: number
  retentionDays: number
  ingestPaused: boolean
  warning: boolean
}

interface UserRow {
  id: string
  email: string
  name: string
  role: string
}

export default function SettingsPage() {
  const [usage, setUsage] = useState<Usage | null>(null)
  const [users, setUsers] = useState<UserRow[] | null>(null)
  const [usageError, setUsageError] = useState<string | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('analyst')

  useEffect(() => {
    let cancelled = false
    async function load() {
      const usageResponse = await fetch('/api/usage', { cache: 'no-store' })
      const usageBody = await usageResponse.json()
      if (cancelled) return
      if (!usageResponse.ok) setUsageError(usageBody.error ?? 'Failed to load usage')
      else setUsage(usageBody)

      const usersResponse = await fetch('/api/users', { cache: 'no-store' })
      const usersBody = await usersResponse.json()
      if (cancelled) return
      if (usersResponse.status === 401) {
        setAuthError('Sign in to manage seats.')
        setUsers(null)
      } else if (!usersResponse.ok) {
        setAuthError(usersBody.error ?? 'Failed to load users')
      } else {
        setUsers(usersBody.users)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  async function invite(event: FormEvent) {
    event.preventDefault()
    setInviteError(null)
    const response = await fetch('/api/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, name, password, role }),
    })
    const body = await response.json()
    if (!response.ok) {
      setInviteError(body.error ?? 'Invite failed')
      return
    }
    setUsers((current) => [...(current ?? []), body.user])
    setEmail('')
    setName('')
    setPassword('')
  }

  const eventRatio = usage ? usage.eventsThisMonth / Math.max(1, usage.monthlyEvents) : 0

  return (
    <>
      <div className="card">
        <div className="card-title">Plan and budget</div>
        {usageError && <div className="error-banner">{usageError}</div>}
        {usage && (
          <>
            {usage.ingestPaused && (
              <div className="error-banner">Ingest is paused: monthly event budget is used up.</div>
            )}
            {usage.warning && !usage.ingestPaused && (
              <div className="incident">This instance is over 80% of its monthly event budget.</div>
            )}
            <dl className="detail-grid">
              <div>
                <dt>Product</dt>
                <dd>{usage.productName}</dd>
              </div>
              <div>
                <dt>Company</dt>
                <dd>{usage.orgName}</dd>
              </div>
              <div>
                <dt>Plan</dt>
                <dd>{usage.planName}</dd>
              </div>
              <div>
                <dt>Events this month</dt>
                <dd>
                  {usage.eventsThisMonth.toLocaleString()} / {usage.monthlyEvents.toLocaleString()} ({Math.round(eventRatio * 100)}%)
                </dd>
              </div>
              <div>
                <dt>Peak events / minute</dt>
                <dd>{usage.eventsPerMinute.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Projects</dt>
                <dd>
                  {usage.projects} / {usage.maxProjects}
                </dd>
              </div>
              <div>
                <dt>Seats</dt>
                <dd>
                  {usage.seats} / {usage.seatLimit}
                </dd>
              </div>
              <div>
                <dt>Retention</dt>
                <dd>{usage.retentionDays} days</dd>
              </div>
            </dl>
          </>
        )}
      </div>

      <div className="card">
        <div className="card-title">Users</div>
        {authError && (
          <p className="muted">
            {authError} <Link href="/login">Sign in</Link>
          </p>
        )}
        {users && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Name</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td>{user.email}</td>
                  <td>{user.name}</td>
                  <td>{user.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {users && (
          <form className="stack-form" onSubmit={invite} style={{ display: 'grid', gap: '0.5rem', marginTop: '1rem' }}>
            <div className="muted">Invite a teammate (counts against seats)</div>
            <input placeholder="Email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            <input placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} required />
            <input placeholder="Temporary password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            <select value={role} onChange={(event) => setRole(event.target.value)}>
              <option value="admin">admin</option>
              <option value="analyst">analyst</option>
              <option value="viewer">viewer</option>
            </select>
            {inviteError && <div className="error-banner">{inviteError}</div>}
            <button type="submit" className="tab active" style={{ border: 0, borderRadius: 8, justifySelf: 'start' }}>
              Invite
            </button>
          </form>
        )}
      </div>
    </>
  )
}
