/**
 * The Websites add-on's one writer (syncShopAddons) and the order of a site
 * change (changeSitesWithBilling), with the database and Stripe FAKED — no
 * request leaves the test. The fake Stripe applies the item changes it is
 * sent, so each test sees what Stripe would hold afterwards.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}
/** Tables whose maybeSingle() read fails (rule 53 paths). */
const failReads = new Set<string>()
/** The order of writes across the fake database and the fake Stripe. */
const events: string[] = []

function query(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  const rows = () => (db[table] ?? []).filter((r) => filters.every((f) => f(r)))
  const q = {
    select: () => q,
    order: () => q,
    like: (col: string, pattern: string) => {
      const prefix = pattern.replace(/%$/, '')
      filters.push((r) => String(r[col]).startsWith(prefix))
      return q
    },
    eq: (col: string, v: unknown) => {
      filters.push((r) => r[col] === v)
      return q
    },
    is: (col: string, v: unknown) => {
      filters.push((r) => (r[col] ?? null) === v)
      return q
    },
    neq: (col: string, v: unknown) => {
      filters.push((r) => r[col] !== v)
      return q
    },
    gt: (col: string, v: number) => {
      filters.push((r) => Number(r[col]) > v)
      return q
    },
    maybeSingle: async () =>
      failReads.has(table) ? { data: null, error: { message: 'connection reset' } } : { data: rows()[0] ?? null, error: null },
    update: (v: Row) => ({
      eq: async (col: string, val: unknown) => {
        for (const r of db[table] ?? []) if (r[col] === val) Object.assign(r, v)
        return { error: null }
      },
    }),
    upsert: async (one: Row | Row[]) => {
      events.push(`upsert ${table}`)
      const list = Array.isArray(one) ? one : [one]
      db[table] = db[table] ?? []
      for (const r of list) {
        const at = db[table].findIndex((x) => x.tenant_id === r.tenant_id && x.code === r.code)
        if (at >= 0) db[table][at] = { ...db[table][at], ...r }
        else db[table].push({ ...r })
      }
      return { error: null }
    },
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null, count: rows().length }).then(ok),
  }
  return q
}
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: query }) }))
// Plan users (rule 76) are their own reads; these tests bill websites and channels only.
const extraUsers = vi.fn(async () => 0)
vi.mock('./plan-users-read', () => ({ loadExtraUsers: () => extraUsers() }))
vi.mock('./plan-locations-read', () => ({ loadExtraLocations: async () => 0 }))

const audit = vi.fn()
const platformAudit = vi.fn()
vi.mock('@/lib/audit', () => ({ logAudit: (a: unknown) => audit(a), logPlatformAudit: (a: unknown) => platformAudit(a) }))

type Item = { id: string; quantity: number; metadata: Record<string, string>; price: Row }
let stripeSub: { id: string; status: string; customer: string; items: { data: Item[] } }
const updates: Array<{ body: Record<string, unknown>; key: string }> = []
let failUpdate = false
let nextItem = 1

const PRICE_META: Record<string, { code: string; interval: 'month' | 'year' }> = {
  price_web_m: { code: 'website', interval: 'month' },
  price_web_y: { code: 'website', interval: 'year' },
  price_vit_m: { code: 'style:vitrina', interval: 'month' },
  price_vit_y: { code: 'style:vitrina', interval: 'year' },
  price_ch_m: { code: 'channel', interval: 'month' },
  price_ch_y: { code: 'channel', interval: 'year' },
}
const priceObj = (id: string) => ({
  id,
  product: `prod_${PRICE_META[id].code}`,
  metadata: { sol_kind: 'addon', sol_addon_code: PRICE_META[id].code },
  recurring: { interval: PRICE_META[id].interval },
})

/** Applies a form body (items[i][…]) the way Stripe would. */
function applyBody(body: Record<string, unknown>) {
  const byIndex = new Map<string, Record<string, unknown>>()
  for (const [k, v] of Object.entries(body)) {
    const m = /^items\[(\d+)\]\[(\w+)\](?:\[(\w+)\])?$/.exec(k)
    if (!m) continue
    const e = byIndex.get(m[1]) ?? {}
    e[m[3] ? `${m[2]}.${m[3]}` : m[2]] = v
    byIndex.set(m[1], e)
  }
  for (const e of byIndex.values()) {
    if (e.deleted) stripeSub.items.data = stripeSub.items.data.filter((i) => i.id !== e.id)
    else if (e.id) {
      const it = stripeSub.items.data.find((i) => i.id === e.id)!
      if (e.quantity !== undefined) it.quantity = Number(e.quantity)
      if (e.price) it.price = priceObj(String(e.price))
    } else {
      stripeSub.items.data.push({
        id: `si_${nextItem++}`,
        quantity: Number(e.quantity),
        metadata: { sol_addon_code: String(e['metadata.sol_addon_code']) },
        price: priceObj(String(e.price)),
      })
    }
  }
}

vi.mock('@/lib/stripe/saas', async () => {
  const { createHash } = await import('node:crypto')
  return {
    idempotencyKeyFor: (prefix: string, body: Record<string, unknown>) =>
      `${prefix}_${createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 12)}`,
    retrieveSubscription: async () => structuredClone(stripeSub),
    updateSubscriptionItems: async (a: { body: Record<string, unknown>; idempotencyKey: string }) => {
      updates.push({ body: a.body, key: a.idempotencyKey })
      if (failUpdate) throw new Error('Your card was declined.')
      applyBody(a.body)
      return structuredClone(stripeSub)
    },
    createProduct: vi.fn(),
    createRecurringPrice: vi.fn(),
    deactivatePrice: vi.fn(),
    activatePrice: vi.fn(),
    listAllProducts: vi.fn(),
    listPricesForProduct: vi.fn(),
    updateProduct: vi.fn(),
  }
})

const { changeSitesWithBilling, syncShopAddons, reconcileAddons } = await import('./addons-server')

const T = 'tenant-1'

function setup(opts: { status?: string; cycle?: 'monthly' | 'yearly'; comp?: boolean; sites?: string[]; stripeSubId?: string | null } = {}) {
  for (const k of Object.keys(db)) delete db[k]
  db.tenants = [{ id: T, website_billing_comp: opts.comp ?? false }]
  db.tenant_subscriptions = [
    {
      tenant_id: T,
      status: opts.status ?? 'active',
      stripe_subscription_id: opts.stripeSubId === undefined ? 'sub_1' : opts.stripeSubId,
      billing_cycle: opts.cycle ?? 'monthly',
    },
  ]
  db.billing_addon_prices = [
    { code: 'website', amount_monthly: 20, stripe_price_monthly_id: 'price_web_m', stripe_price_yearly_id: 'price_web_y' },
    { code: 'style:vitrina', amount_monthly: 15, stripe_price_monthly_id: 'price_vit_m', stripe_price_yearly_id: 'price_vit_y' },
  ]
  db.storefront_sites = (opts.sites ?? []).map((style, i) => ({ id: `site${i}`, tenant_id: T, style, approval: 'approved', deleted_at: null }))
  db.subscription_plans = [{ stripe_product_id: 'prod_basic' }]
  db.sales_channels = []
  db.tenant_addon_items = []
  const yearly = opts.cycle === 'yearly'
  stripeSub = {
    id: 'sub_1',
    status: opts.status ?? 'active',
    customer: 'cus_1',
    items: {
      data: [
        {
          id: 'si_plan',
          quantity: 1,
          metadata: {},
          price: { id: 'price_basic', product: 'prod_basic', metadata: { sol_kind: 'plan' }, recurring: { interval: yearly ? 'year' : 'month' } },
        },
      ],
    },
  }
}

const addonItems = () =>
  stripeSub.items.data
    .filter((i) => i.id !== 'si_plan')
    .map((i) => `${String(i.price.id)}×${i.quantity}`)
    .sort()

beforeEach(() => {
  updates.length = 0
  failReads.clear()
  events.length = 0
  process.env.STRIPE_SECRET_KEY = 'sk_test_fake'
  audit.mockReset()
  failUpdate = false
  nextItem = 1
})

/** A site insert the way the Websites action does it. */
const addSite = (style: string, ok = true) =>
  vi.fn(async () => {
    if (!ok) return { ok: false as const, error: 'generic' as const }
    db.storefront_sites.push({ id: `new-${style}`, tenant_id: T, style, approval: 'approved', deleted_at: null })
    return { ok: true as const, id: `new-${style}` }
  })

describe('changeSitesWithBilling — adding', () => {
  it('active shop, a website: Stripe takes the item FIRST (proration none), then the site is written', async () => {
    setup({ sites: [] })
    const order: string[] = []
    const write = vi.fn(async () => {
      order.push(`write(stripe has ${addonItems().join(',')})`)
      db.storefront_sites.push({ id: 'n', tenant_id: T, style: 'vitrina', approval: 'approved', deleted_at: null })
      return { ok: true as const, id: 'n' }
    })
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'vitrina' }], write })
    expect(r).toEqual({ ok: true, id: 'n' })
    expect(order).toEqual(['write(stripe has price_vit_m×1,price_web_m×1)'])
    expect(updates).toHaveLength(1)
    expect(updates[0].body.proration_behavior).toBe('none')
    expect(JSON.stringify(updates[0].body)).not.toContain('si_plan')
    expect(addonItems()).toEqual(['price_vit_m×1', 'price_web_m×1'])
    expect(db.tenant_addon_items.map((r) => `${r.code}:${r.quantity}`).sort()).toEqual(['style:vitrina:1', 'website:1'])
    expect(audit.mock.calls.map((c) => (c[0] as Row).action)).toEqual(['website_addon_sync'])
  })

  it('the FIRST website is billed too (Eddy, 2026-12-16): 1 site = 1 website item; refused when past_due', async () => {
    setup({ sites: [] })
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'luxe' }], write: addSite('luxe') })
    expect(r.ok).toBe(true)
    expect(addonItems()).toEqual(['price_web_m×1'])
    setup({ status: 'past_due', sites: [] })
    updates.length = 0
    const write = addSite('luxe')
    expect(await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'luxe' }], write })).toEqual({
      ok: false,
      error: 'billing_required',
    })
    expect(write).not.toHaveBeenCalled()
    expect(updates).toHaveLength(0)
  })

  it('a website with no website price set bills nothing: written, Stripe never called, even past_due', async () => {
    for (const status of ['active', 'past_due']) {
      setup({ status, sites: [] })
      db.billing_addon_prices = db.billing_addon_prices.filter((p) => p.code !== 'website')
      updates.length = 0
      const write = addSite('luxe')
      const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'luxe' }], write })
      expect(r.ok).toBe(true)
      expect(write).toHaveBeenCalledOnce()
      expect(updates).toHaveLength(0)
      expect(addonItems()).toEqual([])
    }
  })

  it('a website on a premium style bills the website and the style', async () => {
    setup({ sites: [] })
    await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'vitrina' }], write: addSite('vitrina') })
    expect(addonItems()).toEqual(['price_vit_m×1', 'price_web_m×1'])
  })

  it('trialing shop may add too', async () => {
    setup({ status: 'trialing', sites: [] })
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'luxe' }], write: addSite('luxe') })
    expect(r.ok).toBe(true)
    expect(addonItems()).toEqual(['price_web_m×1'])
  })

  it.each(['past_due', 'unpaid', 'incomplete', 'cancelled'])('%s shop: refused, nothing written, Stripe untouched', async (status) => {
    setup({ status, sites: ['luxe'] })
    const write = addSite('luxe')
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'luxe' }], write })
    expect(r).toEqual({ ok: false, error: 'billing_required' })
    expect(write).not.toHaveBeenCalled()
    expect(updates).toHaveLength(0)
  })

  it('no subscription on Stripe: refused', async () => {
    setup({ stripeSubId: null, sites: ['luxe'] })
    const write = addSite('luxe')
    expect(await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'x', next: (s) => [...s, { style: 'luxe' }], write })).toEqual({
      ok: false,
      error: 'billing_required',
    })
    expect(write).not.toHaveBeenCalled()
  })

  it('Stripe refuses: the site is NOT written', async () => {
    setup({ sites: ['luxe'] })
    failUpdate = true
    const write = addSite('luxe')
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'luxe' }], write })
    expect(r).toEqual({ ok: false, error: 'billing_unavailable' })
    expect(write).not.toHaveBeenCalled()
    expect(audit.mock.calls.map((c) => (c[0] as Row).action)).toEqual(['website_addon_sync_failed'])
  })

  it('the site write fails after Stripe took the item: Stripe is put back from the database', async () => {
    setup({ sites: [] })
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'luxe' }], write: addSite('luxe', false) })
    expect(r).toEqual({ ok: false, error: 'generic' })
    expect(updates).toHaveLength(2)
    expect(addonItems()).toEqual([])
  })

  it('complimentary shop: allowed with no subscription, Stripe never called', async () => {
    setup({ comp: true, stripeSubId: null })
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'vitrina' }], write: addSite('vitrina') })
    expect(r.ok).toBe(true)
    expect(updates).toHaveLength(0)
  })

  it('a premium style with no Stripe Price yet: not ready, nothing written', async () => {
    setup({ sites: ['luxe'] })
    db.billing_addon_prices[1].stripe_price_monthly_id = null
    const write = addSite('vitrina')
    expect(await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'x', next: (s) => [...s, { style: 'vitrina' }], write })).toEqual({
      ok: false,
      error: 'addon_not_ready',
    })
    expect(write).not.toHaveBeenCalled()
  })

  it('yearly subscription: the yearly Prices', async () => {
    setup({ cycle: 'yearly', sites: [] })
    await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'vitrina' }], write: addSite('vitrina') })
    expect(addonItems()).toEqual(['price_vit_y×1', 'price_web_y×1'])
  })
})

describe('changeSitesWithBilling — removing', () => {
  it('past_due shop deletes a site: the site goes first, then Stripe drops the items', async () => {
    setup({ status: 'past_due', sites: ['vitrina', 'luxe'] })
    stripeSub.items.data.push(
      { id: 'si_w', quantity: 1, metadata: {}, price: priceObj('price_web_m') },
      { id: 'si_v', quantity: 1, metadata: {}, price: priceObj('price_vit_m') },
    )
    const order: string[] = []
    const write = vi.fn(async () => {
      order.push(`write(stripe has ${addonItems().length})`)
      db.storefront_sites = []
      return { ok: true as const }
    })
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_delete', next: () => [], write })
    expect(r).toEqual({ ok: true })
    expect(order).toEqual(['write(stripe has 2)'])
    expect(addonItems()).toEqual([])
    expect(updates[0].body.proration_behavior).toBe('none')
  })

  it('deleting one of two websites lowers the website item; deleting the last removes it', async () => {
    setup({ sites: ['luxe', 'luxe'] })
    stripeSub.items.data.push({ id: 'si_w', quantity: 2, metadata: {}, price: priceObj('price_web_m') })
    const write = vi.fn(async () => {
      db.storefront_sites = db.storefront_sites.slice(1)
      return { ok: true as const }
    })
    expect(await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_delete', next: (s) => s.slice(1), write })).toEqual({ ok: true })
    expect(addonItems()).toEqual(['price_web_m×1'])
    expect(updates[0].body).toEqual({ proration_behavior: 'none', 'items[0][id]': 'si_w', 'items[0][quantity]': 1 })
    expect(await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_delete', next: (s) => s.slice(1), write })).toEqual({ ok: true })
    expect(addonItems()).toEqual([])
    expect(updates[1].body).toEqual({ proration_behavior: 'none', 'items[0][id]': 'si_w', 'items[0][deleted]': true })
  })

  it('switch back to a free style: the premium item is removed, the website item stays', async () => {
    setup({ sites: ['vitrina', 'luxe'] })
    stripeSub.items.data.push(
      { id: 'si_w', quantity: 2, metadata: {}, price: priceObj('price_web_m') },
      { id: 'si_v', quantity: 1, metadata: {}, price: priceObj('price_vit_m') },
    )
    const write = vi.fn(async () => {
      db.storefront_sites[0].style = 'luxe'
      return { ok: true as const }
    })
    expect((await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'style', next: () => [{ style: 'luxe' }, { style: 'luxe' }], write })).ok).toBe(true)
    expect(addonItems()).toEqual(['price_web_m×2'])
    expect(updates[0].body).toEqual({ proration_behavior: 'none', 'items[0][id]': 'si_v', 'items[0][deleted]': true })
  })

  it('Stripe failing on a removal never undoes it (audited, retried by the reconcile)', async () => {
    setup({ sites: ['luxe', 'luxe'] })
    stripeSub.items.data.push({ id: 'si_w', quantity: 1, metadata: {}, price: priceObj('price_web_m') })
    failUpdate = true
    const write = vi.fn(async () => {
      db.storefront_sites = []
      return { ok: true as const }
    })
    expect(await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_delete', next: () => [], write })).toEqual({ ok: true })
    expect(audit.mock.calls.map((c) => (c[0] as Row).action)).toEqual(['website_addon_sync_failed'])
    failUpdate = false
    expect(await reconcileAddons()).toMatchObject({ applied: 1, failed: 0 })
    expect(addonItems()).toEqual([])
  })
})

describe('changeSitesWithBilling — billing cannot be read', () => {
  it('a removal is still written (never refused); Stripe is left to the nightly reconcile', async () => {
    setup({ sites: ['luxe'] })
    failReads.add('tenants')
    const write = vi.fn(async () => {
      db.storefront_sites = []
      return { ok: true as const }
    })
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_delete', onlyRemoves: true, next: () => [], write })
    expect(r).toEqual({ ok: true })
    expect(write).toHaveBeenCalledOnce()
    expect(updates).toHaveLength(0)
  })

  it('anything that may bill more is refused, nothing written', async () => {
    setup({ sites: [] })
    failReads.add('tenants')
    const write = addSite('vitrina')
    expect(await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'site_add', next: (s) => [...s, { style: 'vitrina' }], write })).toEqual({
      ok: false,
      error: 'billing_unavailable',
    })
    expect(write).not.toHaveBeenCalled()
    expect(updates).toHaveLength(0)
  })
})

describe('syncShopAddons', () => {
  it('is idempotent: the second run finds nothing to do', async () => {
    setup({ sites: ['vitrina', 'vitrina'] })
    expect((await syncShopAddons(T, { reason: 't' })).status).toBe('applied')
    expect(addonItems()).toEqual(['price_vit_m×2', 'price_web_m×2'])
    expect(await syncShopAddons(T, { reason: 't' })).toEqual({ status: 'unchanged' })
    expect(updates).toHaveLength(1)
  })

  it('bills only APPROVED sites: a website waiting for Sol or declined adds nothing (patches/0265)', async () => {
    setup({ sites: ['luxe', 'vitrina'] })
    db.storefront_sites[1].approval = 'pending'
    db.storefront_sites.push({ id: 'd', tenant_id: T, style: 'vitrina', approval: 'declined', deleted_at: null })
    await syncShopAddons(T, { reason: 'test' })
    // One approved free-style site: one website, no premium style.
    expect(addonItems()).toEqual(['price_web_m×1'])
    db.storefront_sites[1].approval = 'approved'
    await syncShopAddons(T, { reason: 'test' })
    expect(addonItems()).toEqual(['price_vit_m×1', 'price_web_m×2'])
  })

  it('a past_due shop is only lowered, never raised', async () => {
    setup({ status: 'past_due', sites: ['luxe', 'luxe'] })
    stripeSub.items.data.push({ id: 'si_w', quantity: 1, metadata: {}, price: priceObj('price_web_m') })
    expect(await syncShopAddons(T, { reason: 't' })).toEqual({ status: 'unchanged' })
    expect(updates).toHaveLength(0)
  })

  it('comp turned on: the shop leftover add-on items are removed', async () => {
    setup({ comp: true, sites: ['vitrina'] })
    stripeSub.items.data.push({ id: 'si_w', quantity: 1, metadata: {}, price: priceObj('price_web_m') })
    expect((await syncShopAddons(T, { reason: 't' })).status).toBe('applied')
    expect(addonItems()).toEqual([])
  })

  it('A → B → A gets three different Idempotency-Keys', async () => {
    setup({ sites: ['luxe', 'luxe'] })
    await syncShopAddons(T, { reason: 't' })
    db.storefront_sites = []
    await syncShopAddons(T, { reason: 't' })
    db.storefront_sites = ['s1', 's2'].map((id) => ({ id, tenant_id: T, style: 'luxe', approval: 'approved', deleted_at: null }))
    await syncShopAddons(T, { reason: 't' })
    expect(new Set(updates.map((u) => u.key)).size).toBe(3)
    expect(addonItems()).toEqual(['price_web_m×2'])
  })

  it('an ended subscription: nothing to do on Stripe', async () => {
    setup({ status: 'cancelled', sites: ['luxe'] })
    expect(await syncShopAddons(T, { reason: 't' })).toEqual({ status: 'no_subscription' })
  })
})

describe('saveAddonPrice (Admin > Websites billing)', () => {
  const meta = (code: string) => ({ sol_kind: 'addon', sol_addon_code: code })
  async function stripeFakes() {
    const s = await import('@/lib/stripe/saas')
    for (const f of [s.createProduct, s.createRecurringPrice, s.deactivatePrice, s.activatePrice, s.listAllProducts, s.listPricesForProduct, s.updateProduct]) {
      vi.mocked(f).mockReset()
    }
    platformAudit.mockReset()
    return s
  }

  it('a new style price: Stripe FIRST (Product, monthly + 12 × yearly), then the amount and ids together; audited', async () => {
    setup()
    db.storefront_styles = [{ slug: 'gala', name_en: 'Gala' }]
    const s = await stripeFakes()
    const order: string[] = []
    vi.mocked(s.listAllProducts).mockResolvedValue([])
    vi.mocked(s.createProduct).mockImplementation(async (a) => {
      order.push('product')
      return { id: 'prod_g', active: true, name: a.name, description: null, metadata: a.metadata ?? {} }
    })
    vi.mocked(s.listPricesForProduct).mockResolvedValue([])
    vi.mocked(s.createRecurringPrice).mockImplementation(async (a) => {
      order.push(`price ${a.interval} ${a.unitAmountCents}`)
      expect(db.billing_addon_prices.find((r) => r.code === 'style:gala')).toBeUndefined()
      return { id: `pg_${a.interval}`, product: a.productId, active: true, currency: 'usd', unit_amount: a.unitAmountCents, recurring: { interval: a.interval, interval_count: 1 }, metadata: a.metadata }
    })
    const { saveAddonPrice } = await import('./addons-server')
    expect(await saveAddonPrice({ code: 'style:gala', amountText: '$15', actorId: 'admin1' })).toEqual({ ok: true, changed: true, cents: 1500 })
    expect(order).toEqual(['product', 'price month 1500', 'price year 18000'])
    expect(db.billing_addon_prices.find((r) => r.code === 'style:gala')).toMatchObject({
      amount_monthly: 15,
      stripe_product_id: 'prod_g',
      stripe_price_monthly_id: 'pg_month',
      stripe_price_yearly_id: 'pg_year',
      updated_by: 'admin1',
    })
    expect(vi.mocked(s.createProduct).mock.calls[0][0]).toEqual({ name: 'Sol website style: Gala', metadata: meta('style:gala') })
    expect(platformAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'website_addon_price',
        userId: 'admin1',
        changes: expect.objectContaining({ code: 'style:gala', from_cents: null, to_cents: 1500, saved: true }),
      }),
    )
  })

  it('Stripe refuses: nothing is written in Sol, nothing audited as saved', async () => {
    setup()
    const s = await stripeFakes()
    vi.mocked(s.listAllProducts).mockResolvedValue([
      { id: 'prod_w', active: true, name: 'Sol website', description: null, metadata: meta('website') },
    ])
    vi.mocked(s.listPricesForProduct).mockRejectedValue(new Error('Stripe is down'))
    const before = structuredClone(db.billing_addon_prices)
    const { saveAddonPrice } = await import('./addons-server')
    expect(await saveAddonPrice({ code: 'website', amountText: '25', actorId: 'admin1' })).toEqual({ ok: false, error: 'stripe_failed' })
    expect(db.billing_addon_prices).toEqual(before)
    expect(platformAudit).not.toHaveBeenCalled()
  })

  it('back to an amount Sol charged before: the old Price is turned on again, no new Price', async () => {
    setup()
    db.billing_addon_prices = [
      { code: 'website', amount_monthly: 25, stripe_product_id: 'prod_w', stripe_price_monthly_id: 'pw25_m', stripe_price_yearly_id: 'pw25_y' },
    ]
    const s = await stripeFakes()
    vi.mocked(s.listAllProducts).mockResolvedValue([
      { id: 'prod_w', active: true, name: 'Sol website', description: null, metadata: meta('website') },
    ])
    const p = (id: string, active: boolean, interval: 'month' | 'year', cents: number) => ({
      id, product: 'prod_w', active, currency: 'usd', unit_amount: cents, recurring: { interval, interval_count: 1 }, metadata: meta('website'),
    })
    vi.mocked(s.listPricesForProduct).mockResolvedValue([
      p('pw25_m', true, 'month', 2500), p('pw25_y', true, 'year', 30000), p('pw20_m', false, 'month', 2000), p('pw20_y', false, 'year', 24000),
    ])
    vi.mocked(s.activatePrice).mockImplementation(async (id: string) => p(id, true, 'month', 0))
    const { saveAddonPrice } = await import('./addons-server')
    expect(await saveAddonPrice({ code: 'website', amountText: '20.00', actorId: 'admin1' })).toMatchObject({ ok: true, changed: true })
    expect(vi.mocked(s.createRecurringPrice)).not.toHaveBeenCalled()
    expect(vi.mocked(s.activatePrice).mock.calls).toEqual([['pw20_m'], ['pw20_y']])
    expect(vi.mocked(s.deactivatePrice).mock.calls).toEqual([['pw25_m'], ['pw25_y']])
    expect(db.billing_addon_prices[0]).toMatchObject({ amount_monthly: 20, stripe_price_monthly_id: 'pw20_m', stripe_price_yearly_id: 'pw20_y' })
  })

  const websiteAt = async (s: Awaited<ReturnType<typeof stripeFakes>>) => {
    db.billing_addon_prices = [
      { code: 'website', amount_monthly: 20, stripe_product_id: 'prod_w', stripe_price_monthly_id: 'price_m20', stripe_price_yearly_id: 'price_y240' },
    ]
    vi.mocked(s.listAllProducts).mockResolvedValue([
      { id: 'prod_w', active: true, name: 'Sol website', description: null, metadata: meta('website') },
    ])
    vi.mocked(s.listPricesForProduct).mockResolvedValue([
      { id: 'price_m20', product: 'prod_w', active: true, currency: 'usd', unit_amount: 2000, recurring: { interval: 'month', interval_count: 1 }, metadata: meta('website') },
      { id: 'price_y240', product: 'prod_w', active: true, currency: 'usd', unit_amount: 24000, recurring: { interval: 'year', interval_count: 1 }, metadata: meta('website') },
    ])
    vi.mocked(s.createRecurringPrice).mockImplementation(async (a) => {
      events.push(`create ${a.interval}`)
      return { id: `price_${a.interval}_${a.unitAmountCents}`, product: a.productId, active: true, currency: 'usd', unit_amount: a.unitAmountCents, recurring: { interval: a.interval, interval_count: 1 }, metadata: a.metadata }
    })
    vi.mocked(s.deactivatePrice).mockImplementation(async (id: string) => {
      events.push(`deactivate ${id}`)
      return { id, product: 'prod_w', active: false, currency: 'usd', unit_amount: 0, recurring: { interval: 'month', interval_count: 1 }, metadata: {} }
    })
  }

  it('a changed amount: BOTH new Prices first, then Sol saves, and only then are the old ones deactivated', async () => {
    setup()
    const s = await stripeFakes()
    await websiteAt(s)
    const { saveAddonPrice } = await import('./addons-server')
    expect(await saveAddonPrice({ code: 'website', amountText: '25', actorId: 'admin1' })).toEqual({ ok: true, changed: true, cents: 2500 })
    expect(events).toEqual(['create month', 'create year', 'upsert billing_addon_prices', 'deactivate price_m20', 'deactivate price_y240'])
    expect(vi.mocked(s.createRecurringPrice).mock.calls.map((c) => [c[0].unitAmountCents, c[0].replacesPriceId])).toEqual([
      [2500, 'price_m20'],
      [30000, 'price_y240'],
    ])
    expect(db.billing_addon_prices[0]).toMatchObject({ amount_monthly: 25, stripe_price_monthly_id: 'price_month_2500', stripe_price_yearly_id: 'price_year_30000' })
    expect(platformAudit.mock.calls[0][0].changes).toMatchObject({ saved: true, retired: ['price_m20', 'price_y240'] })
  })

  it('the yearly Price fails half-way: nothing deactivated, Sol still on the old ACTIVE Prices', async () => {
    setup()
    const s = await stripeFakes()
    await websiteAt(s)
    vi.mocked(s.createRecurringPrice).mockImplementation(async (a) => {
      if (a.interval === 'year') throw new Error('Stripe is down')
      return { id: 'price_month_2500', product: a.productId, active: true, currency: 'usd', unit_amount: 2500, recurring: { interval: 'month', interval_count: 1 }, metadata: a.metadata }
    })
    const before = structuredClone(db.billing_addon_prices)
    const { saveAddonPrice } = await import('./addons-server')
    expect(await saveAddonPrice({ code: 'website', amountText: '25', actorId: 'admin1' })).toEqual({ ok: false, error: 'stripe_failed' })
    expect(vi.mocked(s.deactivatePrice)).not.toHaveBeenCalled()
    expect(db.billing_addon_prices).toEqual(before)
  })

  it('deactivating an old Price fails after the save: still ok (Sol points at the new Prices), logged in the audit', async () => {
    setup()
    const s = await stripeFakes()
    await websiteAt(s)
    vi.mocked(s.deactivatePrice).mockRejectedValueOnce(new Error('rate limited'))
    const { saveAddonPrice } = await import('./addons-server')
    expect(await saveAddonPrice({ code: 'website', amountText: '25', actorId: 'admin1' })).toEqual({ ok: true, changed: true, cents: 2500 })
    expect(db.billing_addon_prices[0]).toMatchObject({ stripe_price_monthly_id: 'price_month_2500', stripe_price_yearly_id: 'price_year_30000' })
    expect(vi.mocked(s.deactivatePrice).mock.calls).toEqual([['price_m20'], ['price_y240']])
    expect(platformAudit.mock.calls[0][0].changes).toMatchObject({ saved: true, retired: ['price_y240'], not_retired: ['price_m20'] })
  })

  it('set to 0: no Price, Sol saved first, then the old Prices are deactivated', async () => {
    setup()
    const s = await stripeFakes()
    await websiteAt(s)
    const { saveAddonPrice } = await import('./addons-server')
    expect(await saveAddonPrice({ code: 'website', amountText: '0', actorId: 'admin1' })).toEqual({ ok: true, changed: true, cents: 0 })
    expect(events).toEqual(['upsert billing_addon_prices', 'deactivate price_m20', 'deactivate price_y240'])
    expect(db.billing_addon_prices[0]).toMatchObject({ amount_monthly: 0, stripe_price_monthly_id: null, stripe_price_yearly_id: null })
  })

  it("Sol's own Stripe key is not set: stripe_not_set_up before anything is read or sent", async () => {
    setup()
    const s = await stripeFakes()
    delete process.env.STRIPE_SECRET_KEY
    const before = structuredClone(db.billing_addon_prices)
    const { saveAddonPrice } = await import('./addons-server')
    expect(await saveAddonPrice({ code: 'website', amountText: '25', actorId: 'admin1' })).toEqual({ ok: false, error: 'stripe_not_set_up' })
    process.env.STRIPE_SECRET_KEY = '  '
    expect(await saveAddonPrice({ code: 'website', amountText: '25', actorId: 'admin1' })).toEqual({ ok: false, error: 'stripe_not_set_up' })
    expect(vi.mocked(s.listAllProducts)).not.toHaveBeenCalled()
    expect(db.billing_addon_prices).toEqual(before)
    expect(platformAudit).not.toHaveBeenCalled()
  })

  it('refused before Stripe: part of a cent, a style not in the catalog; the same amount changes nothing', async () => {
    setup()
    db.storefront_styles = [{ slug: 'vitrina', name_en: 'Vitrina' }]
    const s = await stripeFakes()
    const { saveAddonPrice } = await import('./addons-server')
    expect(await saveAddonPrice({ code: 'website', amountText: '19.995', actorId: 'a' })).toEqual({ ok: false, error: 'amount_fraction' })
    expect(await saveAddonPrice({ code: 'style:nope', amountText: '5', actorId: 'a' })).toEqual({ ok: false, error: 'unknown_code' })
    expect(await saveAddonPrice({ code: 'plan', amountText: '5', actorId: 'a' })).toEqual({ ok: false, error: 'unknown_code' })
    expect(await saveAddonPrice({ code: 'style:vitrina', amountText: '15', actorId: 'a' })).toEqual({ ok: true, changed: false, cents: 1500 })
    expect(vi.mocked(s.listAllProducts)).not.toHaveBeenCalled()
  })
})

describe('moveAddonSubscribers', () => {
  it('items on an older Price move to the current one, from the next bill (proration none); audited per shop', async () => {
    setup({ sites: ['vitrina', 'luxe'] })
    // Stripe holds the website on an older Price (still a website add-on Price).
    PRICE_META.price_web_old = { code: 'website', interval: 'month' }
    stripeSub.items.data.push(
      { id: 'si_w', quantity: 2, metadata: {}, price: priceObj('price_web_old') },
      { id: 'si_v', quantity: 1, metadata: {}, price: priceObj('price_vit_m') },
    )
    const { moveAddonSubscribers } = await import('./addons-server')
    expect(await moveAddonSubscribers('admin1')).toEqual({ checked: 1, applied: 1, failed: 0, notReady: 0 })
    expect(updates).toHaveLength(1)
    expect(updates[0].body).toEqual({ proration_behavior: 'none', 'items[0][id]': 'si_w', 'items[0][quantity]': 2, 'items[0][price]': 'price_web_m' })
    expect(addonItems()).toEqual(['price_vit_m×1', 'price_web_m×2'])
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'website_addon_sync', userId: 'admin1', changes: expect.objectContaining({ reason: 'move_price' }) }))
  })

  it('the nightly reconcile never moves a grandfathered Price', async () => {
    setup({ sites: ['luxe'] })
    PRICE_META.price_web_old = { code: 'website', interval: 'month' }
    stripeSub.items.data.push({ id: 'si_w', quantity: 1, metadata: {}, price: priceObj('price_web_old') })
    expect(await reconcileAddons()).toEqual({ checked: 1, applied: 0, failed: 0, notReady: 0 })
    expect(updates).toHaveLength(0)
  })
})

describe('sales channels on the bill (patches/0275)', () => {
  const priceChannel = () =>
    db.billing_addon_prices.push({ code: 'channel', amount_monthly: 25, stripe_price_monthly_id: 'price_ch_m', stripe_price_yearly_id: 'price_ch_y' })

  it('a connected channel is billed × channels; a disconnected one is not', async () => {
    setup({ sites: [] })
    priceChannel()
    db.sales_channels = [
      { id: 'c1', tenant_id: T, kind: 'shopify', status: 'connected' },
      { id: 'c2', tenant_id: T, kind: 'woocommerce', status: 'disconnected' },
    ]
    const r = await syncShopAddons(T, { reason: 'test' })
    expect(r.status).toBe('applied')
    expect(addonItems()).toEqual(['price_ch_m×1'])
    expect(updates[0].body.proration_behavior).toBe('none')
  })

  it('connecting goes Stripe first through the same writer (nextChannels); a complimentary store pays nothing', async () => {
    setup({ sites: [] })
    priceChannel()
    const write = vi.fn(async () => {
      db.sales_channels.push({ id: 'c1', tenant_id: T, kind: 'shopify', status: 'connected' })
      return { ok: true as const }
    })
    const r = await changeSitesWithBilling({ tenantId: T, actorId: 'u1', reason: 'channel_connect', next: (s) => [...s], nextChannels: (n) => n + 1, write })
    expect(r).toEqual({ ok: true })
    expect(addonItems()).toEqual(['price_ch_m×1'])

    setup({ sites: [], comp: true })
    priceChannel()
    db.sales_channels = [{ id: 'c1', tenant_id: T, kind: 'shopify', status: 'connected' }]
    updates.length = 0
    expect((await syncShopAddons(T, { reason: 'test' })).status).toBe('unchanged')
    expect(updates).toHaveLength(0)
  })
})
