import { describe, expect, it } from 'vitest'
import { ORDER_ERRORS } from '@/lib/store/orders-errors'
import { STOREFRONT_ERRORS, errorBody, fromOrderError, sfError, sfJson } from './errors'

describe('STOREFRONT_ERRORS', () => {
  it('has the contract statuses', () => {
    expect(STOREFRONT_ERRORS.unauthorized).toBe(401)
    expect(STOREFRONT_ERRORS.catalog_off).toBe(403)
    expect(STOREFRONT_ERRORS.not_found).toBe(404)
    expect(STOREFRONT_ERRORS.item_unavailable).toBe(409)
    expect(STOREFRONT_ERRORS.idempotency_in_progress).toBe(409)
    expect(STOREFRONT_ERRORS.invalid).toBe(422)
    expect(STOREFRONT_ERRORS.bad_return_url).toBe(422)
    expect(STOREFRONT_ERRORS.rate_limited).toBe(429)
    expect(STOREFRONT_ERRORS.stripe_not_connected).toBe(503)
    expect(STOREFRONT_ERRORS.generic).toBe(500)
  })
  it('maps every checkout refusal Sol already has', () => {
    for (const e of [...ORDER_ERRORS, 'generic', 'zelle_off'] as const) {
      expect(STOREFRONT_ERRORS[fromOrderError(e)]).toBeGreaterThanOrEqual(400)
      expect(fromOrderError(e)).toBe(e)
    }
  })
})

describe('responses', () => {
  it('error body: code, English message, and only the extras given', () => {
    expect(errorBody('item_unavailable', { skus: ['A'] })).toEqual({
      error: 'item_unavailable',
      message: expect.any(String),
      skus: ['A'],
    })
    expect(Object.keys(errorBody('generic'))).toEqual(['error', 'message'])
  })
  it('every answer carries X-Request-Id, no-store, and never a CORS header', async () => {
    const r = sfError('rate_limited', 'req-1', undefined, { 'Retry-After': '12' })
    expect(r.status).toBe(429)
    expect(r.headers.get('x-request-id')).toBe('req-1')
    expect(r.headers.get('retry-after')).toBe('12')
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(r.headers.get('access-control-allow-origin')).toBeNull()
    expect(await r.json()).toMatchObject({ error: 'rate_limited' })
    const ok = sfJson({ a: 1 }, { requestId: 'req-2', status: 201 })
    expect(ok.status).toBe(201)
    expect(ok.headers.get('content-type')).toMatch(/application\/json/)
  })
})
