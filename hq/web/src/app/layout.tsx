import './globals.css'
import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = { title: 'Tracelyt HQ' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="side">
            <strong>Tracelyt HQ</strong>
            <p className="muted" style={{ color: 'rgba(255,255,255,0.6)' }}>Owner console</p>
            <Link href="/">Clients</Link>
            <Link href="/clients/new">Add client</Link>
            <Link href="/login">Login</Link>
          </aside>
          <div className="main">{children}</div>
        </div>
      </body>
    </html>
  )
}
