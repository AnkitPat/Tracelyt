import type { UsageClient, UsageSnapshot } from './types'

export const httpUsage: UsageClient = {
  async fetchUsage(usageBaseUrl, hqToken) {
    const response = await fetch(`${usageBaseUrl}/api/v1/instance/usage`, {
      headers: { authorization: `Bearer ${hqToken}` },
    })
    if (!response.ok) {
      throw new Error(`usage ${response.status}`)
    }
    return (await response.json()) as UsageSnapshot
  },
}
