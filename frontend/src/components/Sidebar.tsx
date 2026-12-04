'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'

const items = [
  { href: '/', label: 'Dashboard' },
  { href: '/apm', label: 'APM' },
  { href: '/settings', label: 'Settings' },
]

function isActive(pathname: string, href: string) {
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}

const productName = process.env.NEXT_PUBLIC_PRODUCT_NAME || 'Tracelyt'

export function Sidebar() {
  const pathname = usePathname()
  const router = useRouter()
  const [message, setMessage] = useState<string | null>(null)

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' })
    setMessage('Signed out of this instance.')
    router.push('/login')
    router.refresh()
  }

  return (
    <aside className="sidebar">
      <Link href="/" className="sidebar-logo">
        <span className="sidebar-mark" aria-hidden />
        {productName}
      </Link>
      <nav className="sidebar-nav">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`sidebar-link${isActive(pathname, item.href) ? ' active' : ''}`}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="sidebar-footer">
        <Link href="/login" className={`sidebar-link${isActive(pathname, '/login') ? ' active' : ''}`}>
          Login
        </Link>
        <button type="button" className="sidebar-logout" onClick={() => void logout()}>
          Logout
        </button>
        {message && <p className="logout-hint">{message}</p>}
      </div>
    </aside>
  )
}
