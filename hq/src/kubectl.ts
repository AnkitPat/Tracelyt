import { spawn } from 'node:child_process'
import { renderTemplates } from './templates'
import { namespaceFor } from './validate'
import type { Cluster } from './types'

function explainKubectlError(stderr: string): string {
  if (
    stderr.includes('localhost:8080')
    || stderr.includes('current-context is not set')
    || stderr.includes('connection refused')
  ) {
    return 'No Kubernetes cluster is configured. kubectl has no current-context, so it tried http://localhost:8080 and nothing is listening. Install kind or minikube (or set KUBECONFIG to a real cluster) before Add client can create namespace isolation.'
  }
  return stderr.trim() || 'kubectl failed'
}

function kubectl(args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('kubectl', args)
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve(stdout)
      else reject(new Error(explainKubectlError(stderr)))
    })
    if (input) child.stdin.end(input)
    else child.stdin.end()
  })
}

export function kubectlCluster(): Cluster {
  return {
    async applyClient(vars) {
      try {
        await kubectl(['config', 'current-context'])
      } catch (error) {
        throw new Error(explainKubectlError(error instanceof Error ? error.message : String(error)))
      }
      const yaml = renderTemplates(vars)
      await kubectl(['apply', '-f', '-'], yaml)
    },
    async waitHealthy(usageBaseUrl, timeoutMs) {
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        try {
          const response = await fetch(`${usageBaseUrl}/api/health`)
          if (response.ok) return true
        } catch {
          // keep polling
        }
        await new Promise((resolve) => setTimeout(resolve, 3000))
      }
      return false
    },
    async waitJob(namespace, timeoutMs) {
      const seconds = Math.max(30, Math.floor(timeoutMs / 1000))
      try {
        await kubectl(['-n', namespace, 'wait', '--for=condition=complete', 'job/migrate-seed', `--timeout=${seconds}s`])
        return true
      } catch {
        return false
      }
    },
    async scaleApp(namespace, replicas) {
      await kubectl(['-n', namespace, 'scale', 'deployment/backend', `--replicas=${replicas}`])
      await kubectl(['-n', namespace, 'scale', 'deployment/frontend', `--replicas=${replicas}`])
    },
    async readHqToken(namespace) {
      try {
        const stdout = await kubectl([
          '-n',
          namespace,
          'get',
          'secret',
          'instance',
          '-o',
          'jsonpath={.data.HQ_USAGE_TOKEN}',
        ])
        return Buffer.from(stdout.trim(), 'base64').toString('utf8') || null
      } catch {
        return null
      }
    },
    async deleteNamespace(namespace) {
      try {
        await kubectl(['delete', 'namespace', namespace, '--ignore-not-found=true'])
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (message.includes('No Kubernetes cluster')) return
        throw error
      }
    },
  }
}

export function namespaceName(slug: string): string {
  return namespaceFor(slug)
}
