import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { planLicenseEnv } from './plans'
import { renderTemplates } from './templates'

describe('renderTemplates', () => {
  it('renders namespace and domain for a client', () => {
    const yaml = renderTemplates({
      SLUG: 'acme',
      NAMESPACE: 'client-acme',
      DOMAIN: 'acme.localhost',
      OWNER_EMAIL: 'owner@acme.localhost',
      OWNER_PASSWORD: 'pw',
      HQ_USAGE_TOKEN: 'hq_x',
      INGEST_KEY: 'tl_x',
      ...planLicenseEnv('starter', 'ACME'),
    })
    assert.match(yaml, /name: client-acme/)
    assert.match(yaml, /host: acme.localhost/)
    assert.match(yaml, /deny-other-clients/)
    assert.equal(yaml.includes('{{'), false)
  })
})
