import { describe, expect, it } from 'vitest'
import {
  builderLanguage,
  builderStartAddresses,
  buildStartVerdict,
  cleanBuilderUrl,
  readBuildAnswer,
  tocoloroApiBase,
} from './builder'
import { checkTemplate } from './sites'

/** "Create my website" (T-4): the pure rules — the builder's answers, the first addresses, the claim. */

describe('readBuildAnswer', () => {
  it('201 = created, with live / pending', () => {
    expect(readBuildAnswer({ status: 201, body: { url: 'https://acme.soljewelrysuite.com', created: true, address: 'pending' } })).toEqual({
      kind: 'built',
      result: 'created',
      url: 'https://acme.soljewelrysuite.com',
      address: 'pending',
    })
    expect(readBuildAnswer({ status: 201, body: { url: 'https://acme.soljewelrysuite.com', address: 'live' } })).toMatchObject({
      result: 'created',
      address: 'live',
    })
  })
  it('200 = it already had the site', () => {
    expect(readBuildAnswer({ status: 200, body: { url: 'https://eddysjewelers.com', created: false } })).toEqual({
      kind: 'built',
      result: 'exists',
      url: 'https://eddysjewelers.com',
      address: null,
    })
  })
  it('a 2xx without a usable https url is not trusted as built', () => {
    expect(readBuildAnswer({ status: 201, body: { url: 'http://x.com' } })).toEqual({ kind: 'unknown', result: 'unexpected' })
    expect(readBuildAnswer({ status: 200, body: null })).toEqual({ kind: 'unknown', result: 'unexpected' })
  })
  it.each([
    [401, 'unauthorized'],
    [403, 'site_suspended'],
    [409, 'catalog_off'],
    [422, 'invalid'],
    [422, 'no_address'],
    [429, 'rate_limited'],
    [502, 'sol_unreachable'],
    [500, 'failed'],
  ])('%i %s = refused by the builder', (status, error) => {
    expect(readBuildAnswer({ status, body: { error, message: 'x' } })).toEqual({ kind: 'refused', result: error })
  })
  it('an error that is not the contract (a gateway page, a wrong code) is unknown', () => {
    expect(readBuildAnswer({ status: 502, body: null })).toEqual({ kind: 'unknown', result: 'unexpected' })
    expect(readBuildAnswer({ status: 401, body: { error: 'failed' } })).toEqual({ kind: 'unknown', result: 'unexpected' })
    expect(readBuildAnswer({ status: 404, body: { error: 'not_found' } })).toEqual({ kind: 'unknown', result: 'unexpected' })
  })
  it('no answer = unknown', () => {
    expect(readBuildAnswer(null)).toEqual({ kind: 'unknown', result: 'no_answer' })
  })
})

describe('builderStartAddresses', () => {
  it("is the builder's address for the slug, with an order page the site checks accept", () => {
    const a = builderStartAddresses('eddys')!
    expect(a).toEqual({
      name: 'eddys.soljewelrysuite.com',
      hosts: ['eddys.soljewelrysuite.com'],
      orderPageTemplate: 'https://eddys.soljewelrysuite.com/order/{token}',
    })
    expect(checkTemplate(a.orderPageTemplate, a.hosts, '{token}')).toBe(a.orderPageTemplate)
  })
  it('refuses a slug that is not a web address label', () => {
    expect(builderStartAddresses(null)).toBeNull()
    expect(builderStartAddresses('')).toBeNull()
    expect(builderStartAddresses('-bad')).toBeNull()
    expect(builderStartAddresses('a.b')).toBeNull()
  })
})

describe('buildStartVerdict', () => {
  const now = new Date('2026-12-16T12:00:00Z')
  it('built = nothing to do', () => {
    expect(buildStartVerdict({ builder_result: 'created', builder_result_at: '2026-12-16T11:00:00Z' }, now)).toBe('already_built')
    expect(buildStartVerdict({ builder_result: 'exists', builder_result_at: '2026-12-16T11:00:00Z' }, now)).toBe('already_built')
  })
  it('a fresh sending claim blocks a second press; a stale one does not', () => {
    expect(buildStartVerdict({ builder_result: 'sending', builder_result_at: '2026-12-16T11:59:30Z' }, now)).toBe('in_progress')
    expect(buildStartVerdict({ builder_result: 'sending', builder_result_at: '2026-12-16T11:57:00Z' }, now)).toBe('ok')
  })
  it('not sent or failed = may go', () => {
    expect(buildStartVerdict({ builder_result: null, builder_result_at: null }, now)).toBe('ok')
    expect(buildStartVerdict({ builder_result: 'failed', builder_result_at: '2026-12-16T11:59:59Z' }, now)).toBe('ok')
  })
})

describe('small rules', () => {
  it('language: es or en', () => {
    expect(builderLanguage('es')).toBe('es')
    expect(builderLanguage('fr')).toBe('en')
    expect(builderLanguage(undefined)).toBe('en')
  })
  it('the API base: default tocoloro.com, https only', () => {
    expect(tocoloroApiBase(undefined)).toBe('https://tocoloro.com')
    expect(tocoloroApiBase('https://staging.tocoloro.com/')).toBe('https://staging.tocoloro.com')
    expect(() => tocoloroApiBase('http://tocoloro.com')).toThrow()
  })
  it('cleanBuilderUrl', () => {
    expect(cleanBuilderUrl('https://a.soljewelrysuite.com/')).toBe('https://a.soljewelrysuite.com/')
    expect(cleanBuilderUrl('https://a.com:8443')).toBeNull()
    expect(cleanBuilderUrl('https://u:p@a.com')).toBeNull()
    expect(cleanBuilderUrl('javascript:alert(1)')).toBeNull()
    expect(cleanBuilderUrl(42)).toBeNull()
  })
})
