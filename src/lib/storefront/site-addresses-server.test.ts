import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The website sets its own addresses (PUT /site, T-3): the same writer as
 * Settings, the lists REPLACED on the token's own site, audited only when
 * something changed — and what rule 69 says follows: order messages link to
 * the new order page, the feed / canonicals to the new product page, and
 * `product_page: null` puts them back on Sol's own pages. Database faked
 * (one table in memory, filters applied), audit faked.
 */

vi.mock('server-only', () => ({}))

type Row = Record<string, unknown>
let sites: Row[] = []
let others: Record<string, Row[]> = {}
const updates: Row[] = []

function from(table: string) {
  const rows = () => (table === 'storefront_sites' ? sites : (others[table] ?? []))
  const filters: Array<(r: Row) => boolean> = []
  let patch: Row | null = null
  const hits = () =>
    rows().filter((r) => filters.every((f) => f(r))).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
    not: (c: string, op: string, v: unknown) => {
      if (op !== 'is' || v !== null) throw new Error('unsupported not()')
      filters.push((r) => (r[c] ?? null) !== null)
      return q
    },
    order: () => q,
    limit: () => q,
    update: (v: Row) => ((patch = v), q),
    maybeSingle: async () => {
      const hit = hits()[0] ?? null
      if (patch && hit) {
        updates.push(patch)
        Object.assign(hit, patch)
      }
      return { data: hit ? { ...hit } : null, error: null }
    },
  }
  return q
}
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from }) }))

const logAudit = vi.fn(async (..._a: unknown[]) => {})
vi.mock('@/lib/audit', () => ({ logAudit: (...a: unknown[]) => logAudit(...a) }))

const { registerSiteAddresses, saveSiteAddresses } = await import('./site-addresses-server')
const { siteOrderTemplate, siteLinks } = await import('./links-server')
const { shopMeta } = await import('./links-server')
const { shapeShop } = await import('./shape')
const { orderLinkFor, productPageUrl } = await import('./sites')

const SITE = '8aea0374-1049-46c0-83d6-a038c631dd1f'
const caller = { tenantId: 't1', siteId: SITE, tokenId: 'tok-1' }

const testSite = (over: Row = {}): Row => ({
  id: SITE,
  tenant_id: 't1',
  name: 'Eddy test site',
  deleted_at: null,
  billing_suspended_at: null,
  approval: 'approved',
  created_at: '2026-12-10T00:00:00Z',
  hosts: ['eddys-jewelers.com'],
  order_page_template: 'https://eddys-jewelers.com/order/{token}',
  product_page_template: null,
  pieces: 'all',
  ...over,
})

const body = {
  hosts: ['eddysjewelers.com', 'www.eddysjewelers.com'],
  order_page: 'https://eddysjewelers.com/order/{token}',
  product_page: 'https://eddysjewelers.com/shop/{sku}' as string | null,
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.soljewelrysuite.com')
  vi.stubEnv('NEXT_PUBLIC_BASE_DOMAIN', 'soljewelrysuite.com')
  sites = [testSite()]
  others = {
    tenants: [{ id: 't1', updated_at: '2026-12-01T00:00:00Z' }],
    settings: [{ tenant_id: 't1', updated_at: '2026-12-01T00:00:00Z', zelle_recipient: null }],
  }
  updates.length = 0
  logAudit.mockClear()
})

describe('registerSiteAddresses', () => {
  it('replaces the lists on the token site, answers the saved values, audits old / new by site', async () => {
    const r = await registerSiteAddresses(caller, body)
    expect(r).toEqual({ status: 200, body: { ...body, changed: true } })
    expect(sites[0]).toMatchObject({
      hosts: ['eddysjewelers.com', 'www.eddysjewelers.com'],
      order_page_template: 'https://eddysjewelers.com/order/{token}',
      product_page_template: 'https://eddysjewelers.com/shop/{sku}',
    })
    // Only the three address columns are written — never the name, style, webhook…
    expect(Object.keys(updates[0]).sort()).toEqual(['hosts', 'order_page_template', 'product_page_template'])
    expect(logAudit).toHaveBeenCalledTimes(1)
    expect(logAudit.mock.calls[0][0]).toEqual({
      tenantId: 't1',
      userId: null,
      action: 'storefront_site_registered',
      tableName: 'storefront_sites',
      recordId: SITE,
      changes: {
        by: 'site',
        token_id: 'tok-1',
        old: { hosts: ['eddys-jewelers.com'], order_page: 'https://eddys-jewelers.com/order/{token}', product_page: null },
        new: { hosts: body.hosts, order_page: body.order_page, product_page: body.product_page },
      },
    })
  })

  it('cleans like Settings: hosts lowercased and deduped, answer = what was saved', async () => {
    const r = await registerSiteAddresses(caller, { ...body, hosts: ['EddysJewelers.com', 'www.eddysjewelers.com', 'eddysjewelers.com'] })
    expect(r.status).toBe(200)
    expect((r.body as { hosts: string[] }).hosts).toEqual(['eddysjewelers.com', 'www.eddysjewelers.com'])
  })

  it('the same addresses again: 200 changed false, nothing written, no audit row', async () => {
    await registerSiteAddresses(caller, body)
    updates.length = 0
    logAudit.mockClear()
    const r = await registerSiteAddresses(caller, body)
    expect(r).toEqual({ status: 200, body: { ...body, changed: false } })
    expect(updates).toHaveLength(0)
    expect(logAudit).not.toHaveBeenCalled()
  })

  it.each([
    // No hosts is fine (patches/0270) — but an order page must be on one of them.
    ['order_page', { hosts: [] }],
    ['hosts', { hosts: ['not a host'] }],
    ['hosts', { hosts: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com'] }],
    ['hosts', { hosts: ['app.soljewelrysuite.com'] }],
    ['hosts', { hosts: ['shop.soljewelrysuite.com'] }],
    ['order_page', { order_page: 'https://{host}/order/{token}' }],
    ['order_page', { order_page: 'https://evil.com/order/{token}' }],
    ['order_page', { order_page: 'http://eddysjewelers.com/order/{token}' }],
    ['order_page', { order_page: 'https://eddysjewelers.com/order/' }],
    ['product_page', { product_page: 'https://eddysjewelers.com/shop/{token}' }],
    ['product_page', { product_page: 'https://eddysjewelers.com/shop/{sku}#x' }],
  ])('a bad %s is 422 bad_site with the field; nothing written', async (field, over) => {
    const r = await registerSiteAddresses(caller, { ...body, ...over })
    expect(r.status).toBe(422)
    expect(r.body).toMatchObject({ error: 'bad_site', field })
    expect(updates).toHaveLength(0)
    expect(logAudit).not.toHaveBeenCalled()
  })

  it('a website added with its name only (no addresses, patches/0270) gets them from PUT /site', async () => {
    sites = [testSite({ hosts: [], order_page_template: null, product_page_template: null })]
    const r = await registerSiteAddresses(caller, body)
    expect(r).toEqual({ status: 200, body: { ...body, changed: true } })
    expect(sites[0]).toMatchObject({
      hosts: ['eddysjewelers.com', 'www.eddysjewelers.com'],
      order_page_template: 'https://eddysjewelers.com/order/{token}',
    })
    expect(logAudit.mock.calls[0][0]).toMatchObject({
      changes: { by: 'site', old: { hosts: [], order_page: null, product_page: null } },
    })
  })

  it('a site gone since the token check is 401, nothing written', async () => {
    sites = [testSite({ deleted_at: '2026-12-16T00:00:00Z' })]
    const r = await registerSiteAddresses(caller, body)
    expect(r.status).toBe(401)
    expect(updates).toHaveLength(0)
  })

  it("never writes another shop's site with the same id", async () => {
    sites = [testSite({ tenant_id: 'other' })]
    const r = await registerSiteAddresses(caller, body)
    expect(r.status).toBe(401)
    expect(sites[0].hosts).toEqual(['eddys-jewelers.com'])
  })
})

describe('what follows a change (rule 69)', () => {
  it('order messages link to the new order page', async () => {
    await registerSiteAddresses(caller, body)
    const template = await siteOrderTemplate('t1', SITE)
    expect(orderLinkFor({ solLink: 'https://app.soljewelrysuite.com/s/eddys/order/abc', siteTemplate: template, token: 'abc' })).toBe(
      'https://eddysjewelers.com/order/abc',
    )
  })

  it('the feed / canonicals follow the product page; null puts them back on Sol', async () => {
    expect(await siteLinks('t1')).toBeNull()
    await registerSiteAddresses(caller, body)
    const links = await siteLinks('t1')
    expect(links).toEqual({ productTemplate: 'https://eddysjewelers.com/shop/{sku}', home: 'https://eddysjewelers.com/', pieces: 'all' })
    expect(productPageUrl(links!.productTemplate, 'INV-1')).toBe('https://eddysjewelers.com/shop/INV-1')
    await registerSiteAddresses(caller, { ...body, product_page: null })
    expect(sites[0].product_page_template).toBeNull()
    expect(await siteLinks('t1')).toBeNull()
  })
})

describe('saveSiteAddresses (Settings)', () => {
  it('writes the name too when given, even with the same addresses', async () => {
    const r = await saveSiteAddresses({
      tenantId: 't1',
      siteId: SITE,
      name: 'Renamed',
      value: { hosts: ['eddys-jewelers.com'], orderPageTemplate: 'https://eddys-jewelers.com/order/{token}', productPageTemplate: null },
    })
    expect(r).toMatchObject({ ok: true, changed: true })
    expect(sites[0].name).toBe('Renamed')
  })
})

describe('GET /shop site', () => {
  it('shows the saved hosts, order page and product page (null when unset)', async () => {
    const shape = async () =>
      shapeShop({
        tenant: {
          name: 'S', dba: null, public_slug: 's', public_about: null, public_hours: null, address: null, city: null,
          state: null, zip: null, phone: null, email: null, logo_url: null, has_pawn: false, has_repair: false, has_retail: true,
        },
        store: null,
        zelle: false,
        site: (await shopMeta('t1', SITE)).site,
        portal: null,
        updatedAt: '2026-12-15T14:00:00+00:00',
        appBase: 'https://app.soljewelrysuite.com',
      }).site
    expect(await shape()).toMatchObject({
      hosts: ['eddys-jewelers.com'],
      order_page: 'https://eddys-jewelers.com/order/{token}',
      product_page: null,
    })
    await registerSiteAddresses(caller, body)
    expect(await shape()).toMatchObject({ hosts: body.hosts, order_page: body.order_page, product_page: body.product_page })
  })
})
