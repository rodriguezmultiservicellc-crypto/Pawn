import { describe, expect, it } from 'vitest'
import { buildWebsitesAdmin, type AdminPriceRow, type AdminTenantRow } from './addon-admin'

const prices: AdminPriceRow[] = [
  { code: 'website', amount_monthly: '20.0000', stripe_product_id: 'prod_w', stripe_price_monthly_id: 'pw_m', stripe_price_yearly_id: 'pw_y', updated_at: null },
  { code: 'style:gala', amount_monthly: '15.0000', stripe_product_id: 'prod_g', stripe_price_monthly_id: 'pg_m', stripe_price_yearly_id: null, updated_at: null },
  { code: 'style:modern', amount_monthly: '0.0000', stripe_product_id: null, stripe_price_monthly_id: null, stripe_price_yearly_id: null, updated_at: null },
]
const styles = [
  { slug: 'luxe', name_en: 'Luxe', premium_hint: false, removed_at: null, sort: 0 },
  { slug: 'modern', name_en: 'Modern', premium_hint: false, removed_at: null, sort: 1 },
  { slug: 'gala', name_en: 'Gala', premium_hint: true, removed_at: null, sort: 2 },
  { slug: 'velvet', name_en: 'Velvet', premium_hint: true, removed_at: null, sort: 3 },
  { slug: 'old', name_en: 'Old', premium_hint: false, removed_at: '2026-12-01T00:00:00Z', sort: 4 },
]
const tenant = (id: string, over: Partial<AdminTenantRow> = {}): AdminTenantRow => ({
  id,
  name: id.toUpperCase(),
  dba: null,
  website_billing_comp: false,
  website_billing_comp_reason: null,
  website_billing_comp_at: null,
  ...over,
})

describe('buildWebsitesAdmin', () => {
  const view = buildWebsitesAdmin({
    prices,
    styles,
    sites: [
      { tenant_id: 'a', style: 'gala', billing_suspended_at: null, approval: 'approved' },
      { tenant_id: 'a', style: 'luxe', billing_suspended_at: null, approval: 'approved' },
      { tenant_id: 'b', style: 'gala', billing_suspended_at: null, approval: 'approved' },
      { tenant_id: 'c', style: 'luxe', billing_suspended_at: '2026-12-10T00:00:00Z', approval: 'approved' },
      { tenant_id: 'e', style: 'luxe', billing_suspended_at: null, approval: 'approved' },
      { tenant_id: 'e', style: 'luxe', billing_suspended_at: null, approval: 'approved' },
    ],
    tenants: [
      tenant('a'),
      tenant('b'),
      tenant('c'),
      tenant('d', { website_billing_comp: true, website_billing_comp_reason: 'Owner store', website_billing_comp_at: '2026-12-15T00:00:00Z' }),
      tenant('e', { dba: 'Echo Jewelry' }),
      tenant('z'),
    ],
    subs: [
      { tenant_id: 'a', status: 'active', billing_cycle: 'monthly', stripe_subscription_id: 'sub_a' },
      { tenant_id: 'b', status: 'trialing', billing_cycle: 'yearly', stripe_subscription_id: 'sub_b' },
      { tenant_id: 'c', status: 'cancelled', billing_cycle: 'monthly', stripe_subscription_id: 'sub_c' },
      { tenant_id: 'e', status: 'active', billing_cycle: 'monthly', stripe_subscription_id: 'sub_e' },
    ],
    items: [
      { tenant_id: 'a', code: 'website', quantity: 2, stripe_price_id: 'pw_m' },
      { tenant_id: 'a', code: 'style:gala', quantity: 1, stripe_price_id: 'pg_m' },
      { tenant_id: 'b', code: 'website', quantity: 1, stripe_price_id: 'pw_y' },
      { tenant_id: 'b', code: 'style:gala', quantity: 1, stripe_price_id: 'pg_old' },
      { tenant_id: 'e', code: 'website', quantity: 0, stripe_price_id: null },
    ],
  })

  it('prices: cents, on Stripe only with both Prices (0 needs none), stores on an older Price', () => {
    expect(view.website).toEqual({ code: 'website', cents: 2000, onStripe: true, olderPriceShops: 0 })
    const gala = view.styles.find((s) => s.slug === 'gala')!
    expect(gala).toMatchObject({ cents: 1500, onStripe: false, olderPriceShops: 1, offered: true, sites: 2, premiumHint: true })
    expect(view.styles.find((s) => s.slug === 'modern')).toMatchObject({ cents: 0, onStripe: true, offered: true })
    expect(view.olderPriceItems).toBe(1)
  })

  it('a premium-hinted style with no price is not offered; a removed style sorts last', () => {
    expect(view.styles.find((s) => s.slug === 'velvet')).toMatchObject({ cents: null, offered: false })
    expect(view.styles.map((s) => s.slug)).toEqual(['luxe', 'modern', 'gala', 'velvet', 'old'])
    expect(view.styles.at(-1)).toMatchObject({ removed: true, offered: false })
  })

  it('stores with websites or comp, by name; what each pays per bill at today\'s prices', () => {
    expect(view.shops.map((s) => s.tenantId)).toEqual(['a', 'b', 'c', 'd', 'e'])
    const [a, b, c, d, e] = view.shops
    expect(a).toMatchObject({ billing: 'billed', sites: 2, perBillCents: 2 * 2000 + 1500, outOfStep: false, olderPrice: false })
    // Every website is billed (Eddy, 2026-12-16): a pays two websites + gala; b, one website on gala, pays both.
    // Yearly trial: 12 × (website + gala); Stripe has gala on an older Price.
    expect(b).toMatchObject({ billing: 'trial', interval: 'year', perBillCents: 12 * (2000 + 1500), olderPrice: true, outOfStep: false })
    // Ended subscription: its one website at today's price (nothing on Stripe to be out of step with).
    expect(c).toMatchObject({ billing: 'refused', suspended: 1, perBillCents: 2000, outOfStep: false })
    expect(d).toMatchObject({ billing: 'comp', comp: true, compReason: 'Owner store', sites: 0, perBillCents: 0 })
    // Two websites, billed for both, but Stripe holds nothing (quantity 0): out of step.
    expect(e).toMatchObject({ name: 'Echo Jewelry', billing: 'billed', sites: 2, perBillCents: 2 * 2000, outOfStep: true })
  })
})

describe('buildWebsitesAdmin — approval (patches/0265)', () => {
  it('counts and bills only APPROVED sites; waiting / declined ones are listed apart, never billed', () => {
    const view = buildWebsitesAdmin({
      prices,
      styles,
      sites: [
        { tenant_id: 'a', style: 'luxe', billing_suspended_at: null, approval: 'approved' },
        { tenant_id: 'a', style: 'gala', billing_suspended_at: null, approval: 'pending' },
        { tenant_id: 'a', style: 'luxe', billing_suspended_at: null, approval: 'declined' },
        { tenant_id: 'f', style: 'gala', billing_suspended_at: null, approval: 'pending' },
      ],
      tenants: [tenant('a'), tenant('f')],
      subs: [
        { tenant_id: 'a', status: 'active', billing_cycle: 'monthly', stripe_subscription_id: 'sub_a' },
        { tenant_id: 'f', status: 'active', billing_cycle: 'monthly', stripe_subscription_id: 'sub_f' },
      ],
      items: [],
    })
    const [a, f] = view.shops
    expect(a).toMatchObject({ tenantId: 'a', sites: 1, notApproved: 2, perBillCents: 2000, outOfStep: true })
    expect(f).toMatchObject({ tenantId: 'f', sites: 0, notApproved: 1, perBillCents: 0, outOfStep: false })
    expect(view.styles.find((s) => s.slug === 'gala')).toMatchObject({ sites: 0 })
  })
})
