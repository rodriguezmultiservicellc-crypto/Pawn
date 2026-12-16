/**
 * Admin > Websites billing without Sol's own Stripe key (STRIPE_SECRET_KEY):
 * "Move subscribers" answers stripe_not_set_up before touching anything; the
 * comp switch still saves (database only) and Stripe is not called.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const rpc = vi.fn()
vi.mock('@/lib/supabase/guards', () => ({
  requireSuperAdmin: async () => ({ userId: 'admin1', admin: { rpc } }),
}))
vi.mock('@/lib/audit', () => ({ logPlatformAudit: vi.fn() }))
vi.mock('@/lib/storefront/style-catalog-server', () => ({ refreshStyleCatalog: vi.fn() }))
const moveAddonSubscribers = vi.fn()
const syncShopAddons = vi.fn()
vi.mock('@/lib/saas/addons-server', () => ({
  moveAddonSubscribers: (...a: unknown[]) => moveAddonSubscribers(...a),
  syncShopAddons: (...a: unknown[]) => syncShopAddons(...a),
  saveAddonPrice: vi.fn(),
  platformStripeReady: () => !!process.env.STRIPE_SECRET_KEY?.trim(),
}))

const { moveAddonSubscribersAction, setWebsiteCompAction } = await import('./actions')

const TENANT = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  delete process.env.STRIPE_SECRET_KEY
  moveAddonSubscribers.mockReset()
  syncShopAddons.mockReset()
  rpc.mockReset()
})

describe('without the platform Stripe key', () => {
  it('Move subscribers: stripe_not_set_up, Stripe never called', async () => {
    expect(await moveAddonSubscribersAction()).toEqual({ ok: false, error: 'stripe_not_set_up' })
    expect(moveAddonSubscribers).not.toHaveBeenCalled()
  })

  it('comp: saved through tenant_website_comp_set, Stripe not touched, said so', async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    expect(await setWebsiteCompAction(TENANT, true, 'friend of the house')).toEqual({ ok: true, changed: true, billing: 'stripe_not_set_up' })
    expect(rpc).toHaveBeenCalledOnce()
    expect(syncShopAddons).not.toHaveBeenCalled()
  })

  it('with the key: Move subscribers runs', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_fake'
    moveAddonSubscribers.mockResolvedValue({ checked: 0, applied: 0, failed: 0, notReady: 0 })
    expect(await moveAddonSubscribersAction()).toMatchObject({ ok: true })
  })
})
