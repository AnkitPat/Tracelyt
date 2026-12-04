import type { ClientRecord, ClientStore } from './types'

export class MemoryClientStore implements ClientStore {
  private readonly rows = new Map<string, ClientRecord>()

  async findBySlug(slug: string): Promise<ClientRecord | null> {
    return this.rows.get(slug) ?? null
  }

  async findByDomain(domain: string): Promise<ClientRecord | null> {
    return [...this.rows.values()].find((row) => row.domain === domain) ?? null
  }

  async list(): Promise<ClientRecord[]> {
    return [...this.rows.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  async insert(record: ClientRecord): Promise<ClientRecord> {
    this.rows.set(record.slug, { ...record })
    return { ...record }
  }

  async update(slug: string, patch: Partial<ClientRecord>): Promise<ClientRecord> {
    const current = this.rows.get(slug)
    if (!current) throw new Error(`unknown client ${slug}`)
    const next = { ...current, ...patch, slug: current.slug, id: current.id }
    this.rows.set(slug, next)
    return { ...next }
  }

  async remove(slug: string): Promise<void> {
    this.rows.delete(slug)
  }
}
