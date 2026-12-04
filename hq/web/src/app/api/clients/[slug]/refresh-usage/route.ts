import { hqFetch } from '../../../_hq'

export async function POST(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return hqFetch(`/api/clients/${slug}/refresh-usage`, { method: 'POST' })
}
