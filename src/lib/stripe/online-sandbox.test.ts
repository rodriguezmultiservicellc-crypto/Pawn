import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * onlineStripe() for the Storefront API sandbox (patches/0267): the demo shop
 * gets Sol's Stripe TEST key and nothing else; every other shop never sees it.
 */

vi.mock('server-only', () => ({}))

let tenantRow: { storefront_sandbox: boolean } | null = null
let settingsRow: Record<string, unknown> | null = null
let billingRow: Record<string, unknown> | null = null
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({
          data: table === 'tenants' ? tenantRow : table === 'settings' ? settingsRow : billingRow,
          error: null,
        }),
      }
      return q
    },
  }),
}))
vi.mock('@/lib/secrets/vault', () => ({ getTenantSecret: vi.fn(async () => 'sk_live_shop'), setTenantSecret: vi.fn() }))
const stripeFetch = vi.fn()
vi.mock('./http', () => ({ STRIPE_API_VERSION: 'v', stripeFetch }))

const { onlineStripe, sandboxStripeKey } = await import('./online')

beforeEach(() => {
  stripeFetch.mockReset()
  stripeFetch.mockResolvedValue({ id: 'acct_test_sol' })
  tenantRow = { storefront_sandbox: false }
  settingsRow = null
  billingRow = { stripe_account_id: 'acct_shop', billing_enabled: true }
})
afterEach(() => {
  delete process.env.STRIPE_SECRET_KEY_TEST
})

describe('sandboxStripeKey', () => {
  it('takes only a TEST key', () => {
    process.env.STRIPE_SECRET_KEY_TEST = 'sk_live_oops'
    expect(sandboxStripeKey()).toBeNull()
    process.env.STRIPE_SECRET_KEY_TEST = 'sk_test_abc'
    expect(sandboxStripeKey()).toBe('sk_test_abc')
    process.env.STRIPE_SECRET_KEY_TEST = 'rk_test_abc'
    expect(sandboxStripeKey()).toBe('rk_test_abc')
  })
})

describe('onlineStripe', () => {
  it('the demo shop runs on the test key and the test account', async () => {
    tenantRow = { storefront_sandbox: true }
    process.env.STRIPE_SECRET_KEY_TEST = 'sk_test_abc'
    expect(await onlineStripe('demo')).toEqual({ apiKey: 'sk_test_abc', chargeAccountId: 'acct_test_sol' })
    expect(stripeFetch).toHaveBeenCalledWith('/account', { method: 'GET', apiKey: 'sk_test_abc' })
  })

  it('the demo shop without a test key: refused — never falls through to a live account', async () => {
    tenantRow = { storefront_sandbox: true }
    settingsRow = { stripe_charge_mode: 'own_key', stripe_own_account_id: 'acct_x', stripe_own_webhook_endpoint_id: 'we_1' }
    await expect(onlineStripe('demo')).rejects.toThrow('sandbox_stripe_key_missing')
  })

  it('any other shop never gets the test key', async () => {
    process.env.STRIPE_SECRET_KEY_TEST = 'sk_test_abc'
    expect(await onlineStripe('shop')).toEqual({ accountId: 'acct_shop', chargeAccountId: 'acct_shop' })
    settingsRow = { stripe_charge_mode: 'own_key', stripe_own_account_id: 'acct_own', stripe_own_webhook_endpoint_id: 'we_1' }
    expect(await onlineStripe('shop')).toEqual({ apiKey: 'sk_live_shop', chargeAccountId: 'acct_own' })
    expect(stripeFetch).not.toHaveBeenCalled()
  })
})
