import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { generateSessionToken, hashPassword, verifyPassword } from './password'

describe('password hashing', () => {
  it('verifies a matching password and rejects a wrong one', async () => {
    const stored = await hashPassword('devpassword')
    assert.equal(await verifyPassword('devpassword', stored), true)
    assert.equal(await verifyPassword('other', stored), false)
  })

  it('issues sess_ tokens', () => {
    assert.match(generateSessionToken(), /^sess_/)
  })
})
