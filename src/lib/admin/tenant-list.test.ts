import { describe, expect, it } from 'vitest'
import { filterTenants, groupChains, tabCounts, type AdminTenantRow } from './tenant-list'

function row(id: string, over: Partial<AdminTenantRow> = {}): AdminTenantRow {
  return {
    id,
    name: `Store ${id}`,
    dba: null,
    email: null,
    city: null,
    state: null,
    tenant_type: 'standalone',
    parent_tenant_id: null,
    is_active: true,
    created_at: '2026-12-01T00:00:00Z',
    has_pawn: true,
    has_repair: true,
    has_retail: true,
    has_firearms: false,
    store_type_id: null,
    plan: null,
    subscriptionStatus: null,
    ...over,
  }
}

const hq = row('hq', { tenant_type: 'chain_hq', name: 'Chain HQ' })
const b1 = row('b1', { tenant_type: 'shop', parent_tenant_id: 'hq', store_type_id: 'tik' })
const b2 = row('b2', { tenant_type: 'shop', parent_tenant_id: 'hq', is_active: false })
const solo = row('solo', { name: 'Eddy’s Jewelers', city: 'Tampa', store_type_id: 'tik' })
const all = [hq, b1, b2, solo]

describe('tabCounts', () => {
  it('counts every store, those without a type, and each type', () => {
    const c = tabCounts(all)
    expect(c.get('all')).toBe(4)
    expect(c.get('none')).toBe(2)
    expect(c.get('tik')).toBe(2)
  })
})

describe('filterTenants', () => {
  it('filters by tab, active state and search (accents ignored)', () => {
    expect(filterTenants(all, { tab: 'tik', search: '', active: 'all' }).map((r) => r.id)).toEqual(['b1', 'solo'])
    expect(filterTenants(all, { tab: 'all', search: '', active: 'disabled' }).map((r) => r.id)).toEqual(['b2'])
    expect(filterTenants(all, { tab: 'all', search: 'TAMPA', active: 'all' }).map((r) => r.id)).toEqual(['solo'])
    expect(filterTenants([row('x', { name: 'Joyería Sol' })], { tab: 'all', search: 'joyeria', active: 'all' })).toHaveLength(1)
  })
})

describe('groupChains', () => {
  it('folds branches under their HQ', () => {
    const g = groupChains(all, all)
    expect(g).toEqual([
      { kind: 'chain', row: hq, branches: [b1, b2] },
      { kind: 'row', row: solo },
    ])
  })

  it('names a folder after an HQ the filter hid', () => {
    const shown = filterTenants(all, { tab: 'tik', search: '', active: 'all' })
    expect(groupChains(all, shown)).toEqual([
      { kind: 'row', row: solo },
      { kind: 'folder', hqId: 'hq', hqName: 'Chain HQ', branches: [b1] },
    ])
  })

  it('an HQ with no branches shown is still a chain', () => {
    expect(groupChains(all, [hq])).toEqual([{ kind: 'chain', row: hq, branches: [] }])
  })

  it('a branch whose HQ is unknown stays a plain row', () => {
    const lost = row('lost', { tenant_type: 'shop', parent_tenant_id: 'gone' })
    expect(groupChains([lost], [lost])).toEqual([{ kind: 'row', row: lost }])
  })
})
