import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const DIRECTORY = path.join(__dirname, '..', '..', 'infrastructure', 'k8s', 'client')

export function renderTemplates(vars: Record<string, string>): string {
  const files = readdirSync(DIRECTORY).filter((file) => file.endsWith('.yaml')).sort()
  return files.map((file) => {
    let yaml = readFileSync(path.join(DIRECTORY, file), 'utf8')
    for (const [key, value] of Object.entries(vars)) {
      yaml = yaml.replaceAll(`{{${key}}}`, value)
    }
    if (/\{\{[A-Z0-9_]+\}\}/.test(yaml)) {
      throw new Error(`Unrendered placeholder in ${file}`)
    }
    return yaml
  }).join('\n---\n')
}
