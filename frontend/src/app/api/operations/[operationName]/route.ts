import { backendConfig, metricsQuery, proxyBackend } from '../../_backend'

export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  context: { params: Promise<{ operationName: string }> },
) {
  const { projectId } = backendConfig()
  const { operationName } = await context.params
  const encoded = encodeURIComponent(operationName)
  return proxyBackend(`/api/v1/projects/${projectId}/operations/${encoded}/events?${metricsQuery(request)}`)
}
