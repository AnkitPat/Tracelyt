import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { namespaceFor, parseDomain, parseEmail, parseSlug } from './validate'

describe('parseSlug', () => {
  it('accepts dns labels and rejects junk', () => {
    assert.equal(parseSlug('acme'), 'acme')
    assert.equal(parseSlug('ACME-1'), 'acme-1')
    assert.equal(parseSlug('a'), null)
    assert.equal(parseSlug('-acme'), null)
    assert.equal(parseSlug('Acme_Corp'), null)
  })
})

describe('parseDomain', () => {
  it('accepts hostnames including localhost subdomains', () => {
    assert.equal(parseDomain('acme.localhost'), 'acme.localhost')
    assert.equal(parseDomain('observe.acme.com'), 'observe.acme.com')
    assert.equal(parseDomain('no spaces.com'), null)
  })
})

describe('parseEmail', () => {
  it('allows owner@localhost', () => {
    assert.equal(parseEmail('owner@localhost'), 'owner@localhost')
  })
})

describe('namespaceFor', () => {
  it('prefixes client-', () => {
    assert.equal(namespaceFor('acme'), 'client-acme')
  })
})
