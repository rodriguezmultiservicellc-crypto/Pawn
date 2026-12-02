import { describe, expect, it } from 'vitest'
import { periodDates, portfolioStores, type TenantLite } from './scope'

const t = (id: string, over: Partial<TenantLite> = {}): TenantLite => ({
  id,
  name: id.toUpperCase(),
  dba: null,
  tenant_type: 'standalone',
  parent_tenant_id: null,
  is_active: true,
  timezone: 'America/New_York',
  ...over,
})

describe('portfolioStores', () => {
  it('owner / manager memberships count; clerks and the HQ row do not', () => {
    const tenants = [t('a'), t('b'), t('c'), t('hq', { tenant_type: 'chain_hq' })]
    const stores = portfolioStores(
      [
        { tenant_id: 'a', role: 'owner' },
        { tenant_id: 'b', role: 'manager' },
        { tenant_id: 'c', role: 'pawn_clerk' },
        { tenant_id: 'hq', role: 'owner' },
      ],
      tenants,
    )
    expect(stores.map((s) => [s.id, s.access])).toEqual([
      ['a', 'owner'],
      ['b', 'manager'],
    ])
  })

  it('chain_admin at an HQ = every active branch, at owner level; stronger access wins', () => {
    const tenants = [
      t('hq', { tenant_type: 'chain_hq' }),
      t('b1', { tenant_type: 'shop', parent_tenant_id: 'hq', dba: 'Branch One' }),
      t('b2', { tenant_type: 'shop', parent_tenant_id: 'hq' }),
      t('b3', { tenant_type: 'shop', parent_tenant_id: 'hq', is_active: false }),
      t('other', { tenant_type: 'shop', parent_tenant_id: 'hq2' }),
    ]
    const stores = portfolioStores(
      [
        { tenant_id: 'b2', role: 'manager' },
        { tenant_id: 'hq', role: 'chain_admin' },
      ],
      tenants,
    )
    expect(stores).toEqual([
      { id: 'b2', name: 'B2', timezone: 'America/New_York', access: 'owner', chainId: 'hq' },
      { id: 'b1', name: 'Branch One', timezone: 'America/New_York', access: 'owner', chainId: 'hq' },
    ])
  })
})

describe('periodDates', () => {
  it('month and year start from the store’s own today', () => {
    expect(periodDates('2026-12-01')).toEqual({ today: '2026-12-01', monthStart: '2026-12-01', yearStart: '2026-01-01' })
  })
})
