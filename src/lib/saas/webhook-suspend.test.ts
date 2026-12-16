/**
 * A Sol subscription that ends suspends the shop's websites — never a
 * complimentary shop's — and zeroes the add-on mirror. Database faked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./dunning', () => ({ sendDunningEmail: vi.fn() }))
vi.mock('./admin-notify', () => ({ sendNewTenantSignupNotification: vi.fn() }))
vi.mock('./addons-server', () => ({ syncShopAddons: vi.fn() }))
const audit = vi.fn()
vi.mock('@/lib/audit', () => ({ logAudit: (a: unknown) => audit(a) }))

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}
function query(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  let patch: Row | null = null
  const rows = () => (db[table] ?? []).filter((r) => filters.every((f) => f(r)))
  const q = {
    select: () => q,
    update: (v: Row) => {
      patch = v
      return q
    },
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) => {
      const hit = rows()
      if (patch) for (const r of hit) Object.assign(r, patch)
      return Promise.resolve({ data: hit, error: null }).then(ok)
    },
  }
  return q
}
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: query }) }))

const { suspendWebsitesForBilling } = await import('./webhook-handlers')

function setup(comp: boolean) {
  db.tenants = [{ id: 't1', website_billing_comp: comp }]
  db.tenant_addon_items = [{ tenant_id: 't1', code: 'website', quantity: 2, stripe_subscription_item_id: 'si_w', stripe_price_id: 'p' }]
  db.storefront_sites = [
    { id: 's1', tenant_id: 't1', deleted_at: null, billing_suspended_at: null },
    { id: 's2', tenant_id: 't1', deleted_at: '2026-12-01', billing_suspended_at: null },
    { id: 's3', tenant_id: 't2', deleted_at: null, billing_suspended_at: null },
  ]
}

beforeEach(() => audit.mockReset())

describe('suspendWebsitesForBilling', () => {
  it("suspends the shop's live sites only, zeroes the mirror, audits", async () => {
    setup(false)
    expect(await suspendWebsitesForBilling('t1', 'sub_1')).toBe(1)
    expect(db.storefront_sites.map((s) => [s.id, !!s.billing_suspended_at])).toEqual([
      ['s1', true],
      ['s2', false],
      ['s3', false],
    ])
    expect(db.tenant_addon_items[0]).toMatchObject({ quantity: 0, stripe_subscription_item_id: null })
    expect(audit.mock.calls[0][0]).toMatchObject({ action: 'website_billing_suspend', changes: { suspended: true, site_ids: ['s1'] } })
  })

  it('a complimentary shop is never suspended', async () => {
    setup(true)
    expect(await suspendWebsitesForBilling('t1', 'sub_1')).toBe(0)
    expect(db.storefront_sites.every((s) => !s.billing_suspended_at)).toBe(true)
    expect(audit).not.toHaveBeenCalled()
  })
})
