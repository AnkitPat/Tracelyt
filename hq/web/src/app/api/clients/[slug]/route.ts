import { hqFetch } from '../../_hq'

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return hqFetch(`/api/clients/${slug}`)
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return hqFetch(`/api/clients/${slug}`, { method: 'DELETE' })
}
