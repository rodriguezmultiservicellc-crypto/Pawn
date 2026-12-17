/**
 * A Sol subscription that ends suspends the shop's websites — never a
 * complimentary shop's — and zeroes the add-on mirror. Database faked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./dunning', () => ({ sendDunningEmail: vi.fn(async () => undefined) }))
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
const rpc = vi.fn(async (_fn: string, _args: Record<string, unknown>) => ({ data: true, error: null }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: query, rpc }) }))

const { suspendWebsitesForBilling, handleSubscriptionDeleted } = await import('./webhook-handlers')

function setup(comp: boolean) {
  db.tenants = [{ id: 't1', website_billing_comp: comp }]
  db.tenant_addon_items = [{ tenant_id: 't1', code: 'website', quantity: 2, stripe_subscription_item_id: 'si_w', stripe_price_id: 'p' }]
  db.storefront_sites = [
    { id: 's1', tenant_id: 't1', deleted_at: null, billing_suspended_at: null },
    { id: 's2', tenant_id: 't1', deleted_at: '2026-12-01', billing_suspended_at: null },
    { id: 's3', tenant_id: 't2', deleted_at: null, billing_suspended_at: null },
  ]
}

beforeEach(() => {
  audit.mockReset()
  rpc.mockClear()
})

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

describe('handleSubscriptionDeleted', () => {
  const deleted = (id: string) =>
    ({
      id,
      customer: 'cus_1',
      status: 'canceled',
      metadata: { tenant_id: 't1' },
      items: { data: [] },
      current_period_start: null,
      current_period_end: null,
      trial_end: null,
      cancel_at_period_end: false,
      canceled_at: 1_765_000_000,
    }) as Parameters<typeof handleSubscriptionDeleted>[0]

  it('an old / replaced subscription ending changes nothing: row, mirror and sites stay', async () => {
    setup(false)
    db.tenant_subscriptions = [{ tenant_id: 't1', status: 'active', stripe_subscription_id: 'sub_new' }]
    expect(await handleSubscriptionDeleted(deleted('sub_old'))).toEqual({ ok: true, tenantId: 't1', reason: 'not_current_subscription' })
    expect(db.tenant_subscriptions[0].status).toBe('active')
    expect(db.tenant_addon_items[0]).toMatchObject({ quantity: 2, stripe_subscription_item_id: 'si_w' })
    expect(db.storefront_sites.every((s) => !s.billing_suspended_at)).toBe(true)
    expect(audit).not.toHaveBeenCalled()
  })

  it('the stored subscription ending: cancelled, mirror zeroed, sites suspended', async () => {
    setup(false)
    db.tenant_subscriptions = [{ tenant_id: 't1', status: 'active', stripe_subscription_id: 'sub_new' }]
    expect(await handleSubscriptionDeleted(deleted('sub_new'))).toEqual({ ok: true, tenantId: 't1' })
    expect(db.tenant_subscriptions[0].status).toBe('cancelled')
    expect(db.tenant_addon_items[0].quantity).toBe(0)
    expect(db.storefront_sites.find((s) => s.id === 's1')?.billing_suspended_at).toBeTruthy()
    // The promo is kept only while subscribed (patches/0288-0289).
    expect(rpc).toHaveBeenCalledWith('tenant_promo_price_set', {
      p_tenant: 't1',
      p_on: false,
      p_actor: null,
      p_reason: 'subscription_ended',
    })
  })

  it('no stored subscription id: as before (cancelled + suspended)', async () => {
    setup(false)
    db.tenant_subscriptions = [{ tenant_id: 't1', status: 'active', stripe_subscription_id: null }]
    expect((await handleSubscriptionDeleted(deleted('sub_x'))).ok).toBe(true)
    expect(db.tenant_subscriptions[0].status).toBe('cancelled')
    expect(db.storefront_sites.find((s) => s.id === 's1')?.billing_suspended_at).toBeTruthy()
  })
})
