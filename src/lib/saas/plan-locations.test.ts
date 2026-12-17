import { describe, expect, it } from 'vitest'
import {
  billingStoreOfRow,
  extraLocationsFor,
  isLocation,
  locationDecision,
  locationsByStore,
  maxLocationsOf,
  planLocationErrorCode,
  type StoreRow,
} from './plan-locations'

const store = (id: string, over: Partial<StoreRow> = {}): StoreRow => ({
  id,
  parent_tenant_id: null,
  tenant_type: 'standalone',
  is_active: true,
  deleted_at: null,
  ...over,
})

describe('isLocation / billingStoreOfRow', () => {
  it('active, not deleted, not a head office', () => {
    expect(isLocation(store('a'))).toBe(true)
    expect(isLocation(store('a', { tenant_type: 'chain_hq' }))).toBe(false)
    expect(isLocation(store('a', { is_active: false }))).toBe(false)
    expect(isLocation(store('a', { deleted_at: '2026-12-01' }))).toBe(false)
  })
  it('a branch is billed on its HQ', () => {
    expect(billingStoreOfRow(store('b', { parent_tenant_id: 'hq' }))).toBe('hq')
    expect(billingStoreOfRow(store('s'))).toBe('s')
  })
})

describe('maxLocationsOf / extraLocationsFor', () => {
  it('reads the plan limit; above it is extra', () => {
    expect(maxLocationsOf({ max_locations: 3 })).toBe(3)
    expect(maxLocationsOf({ max_locations: null })).toBeNull()
    expect(maxLocationsOf(null)).toBeNull()
    expect(extraLocationsFor(5, 3)).toBe(2)
    expect(extraLocationsFor(2, 3)).toBe(0)
    expect(extraLocationsFor(9, null)).toBe(0)
  })
})

describe('locationDecision', () => {
  const base = { locations: 3, next: 4, included: 3, comp: false, extraLocationCents: 6900 }
  it('above the plan with a price = billed', () => {
    expect(locationDecision(base)).toEqual({ ok: true, billed: true })
  })
  it('above the plan without a price = refused, unless the superadmin overrides', () => {
    expect(locationDecision({ ...base, extraLocationCents: null })).toEqual({ ok: false, error: 'plan_location_limit', included: 3 })
    expect(locationDecision({ ...base, extraLocationCents: 0 })).toMatchObject({ ok: false })
    expect(locationDecision({ ...base, extraLocationCents: null, override: true })).toEqual({ ok: true, billed: false })
  })
  it('the override never makes a priced location free', () => {
    expect(locationDecision({ ...base, override: true })).toEqual({ ok: true, billed: true })
  })
  it('within the plan, fewer, comp or no limit = not billed', () => {
    expect(locationDecision({ ...base, locations: 1, next: 2 })).toEqual({ ok: true, billed: false })
    expect(locationDecision({ ...base, locations: 5, next: 4, extraLocationCents: null })).toEqual({ ok: true, billed: false })
    expect(locationDecision({ ...base, comp: true, extraLocationCents: null })).toEqual({ ok: true, billed: false })
    expect(locationDecision({ ...base, included: null, extraLocationCents: null })).toEqual({ ok: true, billed: false })
  })
  it('error code carries what the plan includes', () => {
    expect(planLocationErrorCode({ error: 'plan_location_limit', included: 3 })).toBe('plan_location_limit:3')
    expect(planLocationErrorCode({ error: 'billing_unavailable' })).toBe('billing_unavailable')
  })
})

describe('locationsByStore', () => {
  it('counts branches on the HQ, skips the HQ row and closed stores, comp pays none', () => {
    const stores = [
      store('hq', { tenant_type: 'chain_hq' }),
      store('b1', { tenant_type: 'shop', parent_tenant_id: 'hq' }),
      store('b2', { tenant_type: 'shop', parent_tenant_id: 'hq' }),
      store('b3', { tenant_type: 'shop', parent_tenant_id: 'hq' }),
      store('b4', { tenant_type: 'shop', parent_tenant_id: 'hq' }),
      store('b5', { tenant_type: 'shop', parent_tenant_id: 'hq', is_active: false }),
      store('solo'),
      store('free'),
      store('free-b', { tenant_type: 'shop', parent_tenant_id: 'free' }),
    ]
    const out = locationsByStore({ stores, included: (s) => (s === 'hq' ? 3 : 1), comp: new Set(['free']) })
    expect(out.get('hq')).toEqual({ locations: 4, extra: 1 })
    expect(out.get('solo')).toEqual({ locations: 1, extra: 0 })
    expect(out.get('free')).toEqual({ locations: 2, extra: 0 })
  })
})
