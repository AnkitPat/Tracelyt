'use client'

import { usePathname } from 'next/navigation'

function titleFor(pathname: string): string {
  if (pathname.startsWith('/apm')) return 'APM'
  if (pathname.startsWith('/settings')) return 'Settings'
  return 'Dashboard'
}

export function TopBar() {
  const pathname = usePathname()
  return (
    <header className="topbar">
      <h1>{titleFor(pathname)}</h1>
      <div className="topbar-user">
        <span>Local demo</span>
        <span className="avatar">TL</span>
      </div>
    </header>
  )
}
