import './globals.css'
import type { Metadata } from 'next'
import { Sidebar } from '../components/Sidebar'
import { TopBar } from '../components/TopBar'

const productName = process.env.NEXT_PUBLIC_PRODUCT_NAME || 'Tracelyt'
const primary = process.env.NEXT_PUBLIC_PRIMARY_COLOR || '#3b8bff'

export const metadata: Metadata = {
  title: `${productName} APM`,
  description: 'Dedicated instance APM',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const safeColor = /^#[0-9A-Fa-f]{6}$/.test(primary) ? primary : '#3b8bff'
  return (
    <html lang="en">
      <body>
        <style>{`:root { --blue: ${safeColor}; --blue-bright: ${safeColor}; }`}</style>
        <div className="app-shell">
          <Sidebar />
          <div className="app-main">
            <TopBar />
            <div className="app-content">{children}</div>
          </div>
        </div>
      </body>
    </html>
  )
}
