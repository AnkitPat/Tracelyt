import { backendConfig, metricsQuery, proxyBackend } from '../_backend'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { projectId } = backendConfig()
  return proxyBackend(`/api/v1/projects/${projectId}/services?${metricsQuery(request)}`)
}
