import { spawn } from 'node:child_process'
import { dockerLocalCluster } from './local-cluster'
import { kubectlCluster } from './kubectl'
import type { Cluster } from './types'

function kubectlHasContext(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('kubectl', ['config', 'current-context'])
    child.on('error', () => resolve(false))
    child.on('close', (code) => resolve(code === 0))
  })
}

export async function selectCluster(): Promise<{ cluster: Cluster; mode: 'kubectl' | 'local' }> {
  const forced = process.env.HQ_PROVISIONER
  if (forced === 'kubectl') return { cluster: kubectlCluster(), mode: 'kubectl' }
  if (forced === 'local') return { cluster: dockerLocalCluster(), mode: 'local' }
  if (await kubectlHasContext()) return { cluster: kubectlCluster(), mode: 'kubectl' }
  return { cluster: dockerLocalCluster(), mode: 'local' }
}
