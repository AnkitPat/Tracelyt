import { createHash, randomBytes } from 'node:crypto'

export function hashSecret(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function generateHqToken(): { raw: string; hash: string } {
  const raw = `hq_${randomBytes(24).toString('base64url')}`
  return { raw, hash: hashSecret(raw) }
}

export function generateIngestKey(): { raw: string; hash: string } {
  const raw = `tl_${randomBytes(24).toString('base64url')}`
  return { raw, hash: hashSecret(raw) }
}

export function generateOwnerPassword(): string {
  return randomBytes(12).toString('base64url')
}

export function generateSessionToken(): string {
  return `hq_sess_${randomBytes(24).toString('base64url')}`
}
