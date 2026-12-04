import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { TracelytClient } from './client'
import type { OperationType } from './contract'

export interface MonitoredOperation {
  operationName: string
  operationType?: OperationType
  graphqlErrorCount?: number
}

const starts = new WeakMap<object, number>()
const operations = new WeakMap<object, MonitoredOperation>()

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

export function setMonitoredOperation(request: object, details: MonitoredOperation): void {
  operations.set(request, details)
}

export function registerFastifyMonitoring(app: FastifyInstance, client: TracelytClient): void {
  app.addHook('onRequest', async (request: FastifyRequest) => {
    starts.set(request, now())
  })

  app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
    const start = starts.get(request) ?? now()
    const extra = operations.get(request)
    const route = request.routeOptions?.url || request.url.split('?')[0]
    const contentLength = reply.getHeader('content-length')
    const responseBytes = typeof contentLength === 'string' || typeof contentLength === 'number'
      ? Number(contentLength)
      : undefined

    client.record({
      operationName: extra?.operationName ?? `${request.method} ${route}`,
      operationType: extra?.operationType ?? 'query',
      durationMs: Math.max(0, now() - start),
      httpStatus: reply.statusCode,
      graphqlErrorCount: extra?.graphqlErrorCount ?? 0,
      networkError: false,
      source: 'http-server',
      responseBytes: Number.isFinite(responseBytes) && (responseBytes as number) >= 0 ? responseBytes : undefined,
    })
  })
}
