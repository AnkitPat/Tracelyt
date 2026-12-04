const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])$/
const DOMAIN = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

export function parseSlug(value: string): string | null {
  const slug = value.trim().toLowerCase()
  if (slug.length < 2 || slug.length > 32) return null
  if (!SLUG.test(slug)) return null
  return slug
}

export function parseDomain(value: string): string | null {
  const domain = value.trim().toLowerCase()
  if (!DOMAIN.test(domain)) return null
  return domain
}

export function parseEmail(value: string): string | null {
  const email = value.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !email.endsWith('@localhost')) return null
  if (!email.includes('@')) return null
  return email
}

export function namespaceFor(slug: string): string {
  return `client-${slug}`
}
