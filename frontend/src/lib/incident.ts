import type { OperationMetrics } from './types'

export const ERROR_RATE_THRESHOLD = 0.05
export const P95_MS_THRESHOLD = 2000

export function detectIncident(operations: OperationMetrics[]): OperationMetrics | null {
  const flagged = operations.filter(
    (operation) => operation.errorRate >= ERROR_RATE_THRESHOLD || operation.p95Ms >= P95_MS_THRESHOLD,
  )
  if (flagged.length === 0) return null
  return [...flagged].sort((left, right) => right.p95Ms - left.p95Ms || right.errorRate - left.errorRate)[0]
}
