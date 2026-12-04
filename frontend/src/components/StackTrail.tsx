import Link from 'next/link'

export interface StackItem {
  href: string
  label: string
}

export function StackTrail({ items }: { items: StackItem[] }) {
  return (
    <nav className="stack-trail" aria-label="Hierarchy">
      {items.map((item, index) => {
        const current = index === items.length - 1
        return (
          <span key={`${item.href}-${item.label}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            {index > 0 && <span className="stack-sep">›</span>}
            {current ? (
              <span className="stack-chip current">{item.label}</span>
            ) : (
              <Link href={item.href} className="stack-chip">{item.label}</Link>
            )}
          </span>
        )
      })}
    </nav>
  )
}
