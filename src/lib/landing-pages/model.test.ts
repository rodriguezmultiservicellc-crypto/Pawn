import { describe, expect, it } from 'vitest'
import { landingPageInputSchema, shopPublicPages, type ShopForPages } from './model'

const shop: ShopForPages = {
  id: 's1',
  name: "Eddy's Jewelers Corp.",
  dba: null,
  public_slug: 'eddys',
  public_landing_enabled: true,
  public_catalog_enabled: true,
  has_retail: true,
  is_active: true,
  custom_domain: 'eddysjewelers.com',
  custom_domain_verified_at: '2026-12-01T00:00:00Z',
}

describe('shopPublicPages', () => {
  it('lists the store pages with whether each is live', () => {
    expect(shopPublicPages(shop)).toEqual([
      { kind: 'landing', url: '/s/eddys', live: true },
      { kind: 'catalog', url: '/s/eddys/catalog', live: true },
      { kind: 'policies', url: '/s/eddys/policies', live: true },
      { kind: 'domain', url: 'https://eddysjewelers.com', live: true },
    ])
  })
  it('nothing is live while the shop is off or its landing is off; catalog needs retail + its switch', () => {
    expect(shopPublicPages({ ...shop, is_active: false }).every((p) => !p.live)).toBe(true)
    expect(shopPublicPages({ ...shop, public_landing_enabled: false }).every((p) => !p.live)).toBe(true)
    expect(shopPublicPages({ ...shop, has_retail: false }).find((p) => p.kind === 'catalog')?.live).toBe(false)
    expect(shopPublicPages({ ...shop, custom_domain_verified_at: null }).find((p) => p.kind === 'domain')?.live).toBe(false)
  })
  it('no slug and no domain = nothing', () => {
    expect(shopPublicPages({ ...shop, public_slug: null, custom_domain: null })).toEqual([])
  })
})

describe('landingPageInputSchema', () => {
  const ok = { label: 'Log in', url: '/login', category: 'account', tenant_id: '', description: '', sort_order: '10', is_active: true }
  it('a path or an http(s) link; blank shop = platform-wide', () => {
    const r = landingPageInputSchema.parse({ ...ok, tenant_id: null })
    expect(r).toMatchObject({ url: '/login', tenant_id: null, description: null, sort_order: 10 })
    expect(landingPageInputSchema.safeParse({ ...ok, tenant_id: null, url: 'https://solpawn.com' }).success).toBe(true)
    expect(landingPageInputSchema.safeParse({ ...ok, tenant_id: null, url: 'login' }).success).toBe(false)
    expect(landingPageInputSchema.safeParse({ ...ok, tenant_id: null, category: 'blog' }).success).toBe(false)
  })
})
