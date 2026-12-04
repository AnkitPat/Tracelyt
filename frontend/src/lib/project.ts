import type { OperationEventRow } from './types'

export const PROJECT_LABEL = 'Eurocampings GraphQL'

export function eventKey(event: OperationEventRow): string {
  return encodeURIComponent(event.timestamp)
}

export function isErrorEvent(event: OperationEventRow): boolean {
  return event.networkError || event.graphqlErrorCount > 0 || event.httpStatus >= 400
}
