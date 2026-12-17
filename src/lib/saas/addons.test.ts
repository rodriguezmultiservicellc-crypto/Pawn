import { describe, expect, it } from 'vitest'
import {
  addonEligibility,
  addonItemsOf,
  AddonNotReadyError,
  AddonPriceError,
  addonTotalCents,
  billedWebsites,
  decideChange,
  intervalSwapOps,
  isIncrease,
  nextSites,
  itemChanges,
  itemChangesBody,
  shrinkOps,
  subscriptionEditable,
  planIncludesChannels,
  wantedAddonItems,
  type AddonPriceRow,
  type CurrentAddonItem,
} from './addons'

const PRICES: AddonPriceRow[] = [
  { code: 'website', amount_monthly: 20, stripe_price_monthly_id: 'price_web_m', stripe_price_yearly_id: 'price_web_y' },
  { code: 'style:vitrina', amount_monthly: '12.34', stripe_price_monthly_id: 'price_vit_m', stripe_price_yearly_id: 'price_vit_y' },
  { code: 'style:modern', amount_monthly: 0, stripe_price_monthly_id: null, stripe_price_yearly_id: null },
  { code: 'style:gala', amount_monthly: 30, stripe_price_monthly_id: null, stripe_price_yearly_id: null },
]

const want = (sites: string[], interval: 'month' | 'year' = 'month', comp = false) =>
  wantedAddonItems({ sites: sites.map((style) => ({ style })), prices: PRICES, interval, comp })

describe('wantedAddonItems', () => {
  it('website × EVERY site, a premium style × ALL its sites; free styles bill nothing', () => {
    expect(want(['luxe', 'vitrina', 'vitrina', 'modern'])).toEqual([
      { code: 'style:vitrina', quantity: 2, priceId: 'price_vit_m', unitCents: 1234 },
      { code: 'website', quantity: 4, priceId: 'price_web_m', unitCents: 2000 },
    ])
  })

  it('every website is billed (Eddy, 2026-12-16): 1 site = 1 website item, 2 = 2, 3 = 3', () => {
    expect(want(['luxe'])).toEqual([{ code: 'website', quantity: 1, priceId: 'price_web_m', unitCents: 2000 }])
    expect(want(['luxe', 'luxe'])).toEqual([{ code: 'website', quantity: 2, priceId: 'price_web_m', unitCents: 2000 }])
    expect(want(['luxe', 'luxe', 'modern'])).toEqual([{ code: 'website', quantity: 3, priceId: 'price_web_m', unitCents: 2000 }])
    // A premium style bills on top of the website.
    expect(want(['vitrina'])).toEqual([
      { code: 'style:vitrina', quantity: 1, priceId: 'price_vit_m', unitCents: 1234 },
      { code: 'website', quantity: 1, priceId: 'price_web_m', unitCents: 2000 },
    ])
    expect(billedWebsites(0)).toBe(0)
    expect(billedWebsites(1)).toBe(1)
    expect(billedWebsites(2)).toBe(2)
  })

  it('deleting down to no website removes the website item', () => {
    const current = [item('website', 1)]
    expect(itemChanges(want([]), current, 'month')).toEqual([{ kind: 'remove', code: 'website', itemId: 'si_website' }])
    expect(shrinkOps(want([]), current)).toEqual([{ kind: 'remove', code: 'website', itemId: 'si_website' }])
    expect(itemChanges(want(['luxe']), [item('website', 2)], 'month')).toEqual([{ kind: 'set', code: 'website', itemId: 'si_website', quantity: 1 }])
    expect(decideChange({ before: want(['luxe']), after: want([]), eligibility: { kind: 'refused', reason: 'billing_required' } })).toEqual({
      ok: true,
      order: 'db_first',
    })
  })

  it('yearly subscription: the yearly Price at 12 × monthly', () => {
    expect(want(['vitrina', 'luxe'], 'year')).toEqual([
      { code: 'style:vitrina', quantity: 1, priceId: 'price_vit_y', unitCents: 14808 },
      { code: 'website', quantity: 2, priceId: 'price_web_y', unitCents: 24000 },
    ])
  })

  it('a complimentary shop and a shop with no sites are billed nothing', () => {
    expect(want(['vitrina'], 'month', true)).toEqual([])
    expect(want(['vitrina', 'luxe', 'luxe'], 'month', true)).toEqual([])
    expect(want([])).toEqual([])
  })

  it('no website price row = the website itself is free', () => {
    expect(
      wantedAddonItems({
        sites: [{ style: 'luxe' }, { style: 'luxe' }],
        prices: PRICES.filter((p) => p.code !== 'website'),
        interval: 'month',
        comp: false,
      }),
    ).toEqual([])
  })

  it('a priced style not yet on Stripe comes with priceId null', () => {
    expect(want(['gala']).find((w) => w.code === 'style:gala')).toEqual({ code: 'style:gala', quantity: 1, priceId: null, unitCents: 3000 })
  })

  it('a price in part of a cent is never billed: it throws', () => {
    expect(() =>
      wantedAddonItems({
        sites: [{ style: 'luxe' }, { style: 'luxe' }],
        prices: [{ code: 'website', amount_monthly: 12.345, stripe_price_monthly_id: 'p', stripe_price_yearly_id: 'p' }],
        interval: 'month',
        comp: false,
      }),
    ).toThrow(AddonPriceError)
  })

  it('totals per bill', () => {
    expect(addonTotalCents(want(['vitrina', 'luxe']))).toBe(1234 + 2 * 2000)
    expect(addonTotalCents(want(['luxe']))).toBe(2000)
    expect(addonTotalCents(want([]))).toBe(0)
  })
})

describe('addonEligibility', () => {
  const sub = (status: string, id: string | null = 'sub_1') => ({ status, stripeSubscriptionId: id })
  it('active and trialing may add', () => {
    expect(addonEligibility(sub('active'), false)).toEqual({ kind: 'billable', trial: false })
    expect(addonEligibility(sub('trialing'), false)).toEqual({ kind: 'billable', trial: true })
  })
  it('past_due, unpaid, incomplete, cancelled, no Stripe subscription or none: refused', () => {
    for (const s of ['past_due', 'unpaid', 'incomplete', 'incomplete_expired', 'cancelled']) {
      expect(addonEligibility(sub(s), false)).toEqual({ kind: 'refused', reason: 'billing_required' })
    }
    expect(addonEligibility(sub('active', null), false)).toEqual({ kind: 'refused', reason: 'billing_required' })
    expect(addonEligibility(null, false)).toEqual({ kind: 'refused', reason: 'billing_required' })
  })
  it('comp wins over any subscription', () => {
    expect(addonEligibility(sub('past_due'), true)).toEqual({ kind: 'comp' })
    expect(addonEligibility(null, true)).toEqual({ kind: 'comp' })
  })
  it('items can still be removed on a past_due / unpaid subscription, not on an ended one', () => {
    expect(subscriptionEditable(sub('past_due'))).toBe(true)
    expect(subscriptionEditable(sub('unpaid'))).toBe(true)
    expect(subscriptionEditable(sub('cancelled'))).toBe(false)
    expect(subscriptionEditable(sub('active', null))).toBe(false)
    expect(subscriptionEditable(null)).toBe(false)
  })
})

describe('decideChange', () => {
  const billable = { kind: 'billable', trial: false } as const
  const refused = { kind: 'refused', reason: 'billing_required' } as const

  it('adding a billed site (even a second one): Stripe first when eligible, refused when not', () => {
    expect(decideChange({ before: want(['luxe']), after: want(['luxe', 'luxe']), eligibility: billable })).toEqual({ ok: true, order: 'stripe_first' })
    expect(decideChange({ before: want(['luxe']), after: want(['luxe', 'luxe']), eligibility: refused })).toEqual({ ok: false, error: 'billing_required' })
  })

  it('the FIRST website is billed too: Stripe first when eligible, refused when not', () => {
    expect(decideChange({ before: want([]), after: want(['luxe']), eligibility: billable })).toEqual({ ok: true, order: 'stripe_first' })
    expect(decideChange({ before: want([]), after: want(['luxe']), eligibility: refused })).toEqual({ ok: false, error: 'billing_required' })
    expect(decideChange({ before: want([]), after: want(['vitrina']), eligibility: refused })).toEqual({ ok: false, error: 'billing_required' })
  })

  it('removing is never refused, and the site goes first', () => {
    expect(decideChange({ before: want(['vitrina']), after: want([]), eligibility: refused })).toEqual({ ok: true, order: 'db_first' })
    // Switch back to a free style: the premium item goes, nothing is added.
    expect(decideChange({ before: want(['vitrina']), after: want(['luxe']), eligibility: refused })).toEqual({ ok: true, order: 'db_first' })
  })

  it('nothing priced = nothing billed = allowed for anyone', () => {
    expect(decideChange({ before: [], after: [], eligibility: refused })).toEqual({ ok: true, order: 'db_first' })
  })

  it('comp shops never touch Stripe on an add', () => {
    expect(decideChange({ before: want([], 'month', true), after: want(['vitrina'], 'month', true), eligibility: { kind: 'comp' } })).toEqual({
      ok: true,
      order: 'db_first',
    })
  })

  it('a premium style with no Stripe Price yet is not ready', () => {
    expect(decideChange({ before: want(['luxe']), after: want(['gala']), eligibility: billable })).toEqual({ ok: false, error: 'addon_not_ready' })
  })

  it('isIncrease: a second site on the same premium style is an increase', () => {
    expect(isIncrease(want(['vitrina']), want(['vitrina', 'vitrina']))).toBe(true)
    expect(isIncrease(want(['vitrina', 'vitrina']), want(['vitrina']))).toBe(false)
  })
})

const item = (code: string, qty: number, interval: 'month' | 'year' = 'month', id = `si_${code}`): CurrentAddonItem => ({
  itemId: id,
  code,
  priceId: `price_old_${code}`,
  quantity: qty,
  interval,
})

describe('addonItemsOf', () => {
  it('finds add-on items by the Price marker, or the item marker; never the plan item', () => {
    const got = addonItemsOf([
      { id: 'si_plan', price: { id: 'price_basic', metadata: { sol_kind: 'plan' }, recurring: { interval: 'month' } } },
      { id: 'si_web', quantity: 2, price: { id: 'price_web_m', metadata: { sol_kind: 'addon', sol_addon_code: 'website' }, recurring: { interval: 'month' } } },
      { id: 'si_old', metadata: { sol_addon_code: 'style:vitrina' }, price: { id: 'price_x', metadata: {}, recurring: { interval: 'month' } } },
      { id: 'si_other', price: { id: 'price_y', metadata: {}, recurring: { interval: 'month' } } },
    ])
    expect(got).toEqual([
      { itemId: 'si_web', code: 'website', priceId: 'price_web_m', quantity: 2, interval: 'month' },
      { itemId: 'si_old', code: 'style:vitrina', priceId: 'price_x', quantity: 1, interval: 'month' },
    ])
  })
})

describe('itemChanges', () => {
  it('adds what is missing, sets quantities, removes what is no longer wanted', () => {
    const ops = itemChanges(want(['vitrina', 'luxe']), [item('website', 1), item('style:deals', 1)], 'month')
    expect(ops).toEqual([
      { kind: 'set', code: 'website', itemId: 'si_website', quantity: 2 },
      { kind: 'remove', code: 'style:deals', itemId: 'si_style:deals' },
      { kind: 'add', code: 'style:vitrina', priceId: 'price_vit_m', quantity: 1 },
    ])
  })

  it('switch back to a free style = remove the premium item (no proration in the body)', () => {
    const ops = itemChanges(want(['luxe']), [item('website', 1), item('style:vitrina', 1)], 'month')
    expect(ops).toEqual([{ kind: 'remove', code: 'style:vitrina', itemId: 'si_style:vitrina' }])
    expect(itemChangesBody(ops)).toEqual({
      proration_behavior: 'none',
      'items[0][id]': 'si_style:vitrina',
      'items[0][deleted]': true,
    })
  })

  it('two sites on one premium style = quantity 2 on ONE item', () => {
    expect(itemChanges(want(['vitrina', 'vitrina']), [item('website', 1), item('style:vitrina', 1)], 'month')).toEqual([
      { kind: 'set', code: 'website', itemId: 'si_website', quantity: 2 },
      { kind: 'set', code: 'style:vitrina', itemId: 'si_style:vitrina', quantity: 2 },
    ])
  })

  it('nothing to do when Stripe already matches — an old Price is kept (grandfathered)', () => {
    expect(itemChanges(want(['luxe']), [item('website', 1)], 'month')).toEqual([])
  })

  it('Move subscribers: an item on an older Price moves to the current one (and only then)', () => {
    expect(itemChanges(want(['luxe']), [item('website', 2)], 'month', { moveToCurrent: true })).toEqual([
      { kind: 'set', code: 'website', itemId: 'si_website', quantity: 1, priceId: 'price_web_m' },
    ])
    const current = [{ itemId: 'si_w', code: 'website', priceId: 'price_web_m', quantity: 1, interval: 'month' }]
    expect(itemChanges(want(['luxe']), current, 'month', { moveToCurrent: true })).toEqual([])
  })

  it('an item on the wrong interval moves to the right Price', () => {
    expect(itemChanges(want(['luxe'], 'year'), [item('website', 1, 'month')], 'year')).toEqual([
      { kind: 'set', code: 'website', itemId: 'si_website', quantity: 1, priceId: 'price_web_y' },
    ])
  })

  it('a duplicate item of one code is removed', () => {
    expect(itemChanges(want(['luxe']), [item('website', 1), item('website', 1, 'month', 'si_dup')], 'month')).toEqual([
      { kind: 'remove', code: 'website', itemId: 'si_dup' },
    ])
  })

  it('throws when a code to add has no Stripe Price', () => {
    expect(() => itemChanges(want(['gala']), [], 'month')).toThrow(AddonNotReadyError)
  })

  it('the body: one call, every op, proration none, the code on a new item', () => {
    expect(
      itemChangesBody([
        { kind: 'add', code: 'website', priceId: 'price_web_m', quantity: 1 },
        { kind: 'set', code: 'style:vitrina', itemId: 'si_v', quantity: 3 },
      ]),
    ).toEqual({
      proration_behavior: 'none',
      'items[0][price]': 'price_web_m',
      'items[0][quantity]': 1,
      'items[0][metadata][sol_addon_code]': 'website',
      'items[1][id]': 'si_v',
      'items[1][quantity]': 3,
    })
  })

  it('shrinkOps only lowers or removes — never adds, raises or needs a Price', () => {
    const current = [item('website', 3), item('style:vitrina', 1), item('style:gala', 1)]
    expect(shrinkOps(want(['vitrina', 'luxe', 'gala']), current)).toEqual([])
    expect(shrinkOps(want(['luxe']), current)).toEqual([
      { kind: 'set', code: 'website', itemId: 'si_website', quantity: 1 },
      { kind: 'remove', code: 'style:vitrina', itemId: 'si_style:vitrina' },
      { kind: 'remove', code: 'style:gala', itemId: 'si_style:gala' },
    ])
    expect(shrinkOps([], [item('website', 1), item('website', 1, 'month', 'si_dup')])).toEqual([
      { kind: 'remove', code: 'website', itemId: 'si_website' },
      { kind: 'remove', code: 'website', itemId: 'si_dup' },
    ])
  })
})

describe('intervalSwapOps', () => {
  it('moves every add-on item to the new interval, quantity kept', () => {
    expect(intervalSwapOps([item('website', 2), item('style:vitrina', 1, 'year')], PRICES, 'year')).toEqual([
      { kind: 'set', code: 'website', itemId: 'si_website', quantity: 2, priceId: 'price_web_y' },
    ])
  })
  it('refuses when a code has no Price for that interval', () => {
    expect(() => intervalSwapOps([item('style:gala', 1)], PRICES, 'year')).toThrow(AddonNotReadyError)
  })
})

describe('nextSites', () => {
  const s = (...styles: string[]) => styles.map((style) => ({ style }))
  it('added / restyled / removed change exactly one site', () => {
    expect(nextSites.added(s('luxe'), 'vitrina')).toEqual(s('luxe', 'vitrina'))
    expect(nextSites.restyled(s('vitrina', 'vitrina'), 'vitrina', 'luxe')).toEqual(s('luxe', 'vitrina'))
    expect(nextSites.removed(s('vitrina', 'luxe', 'vitrina'), 'vitrina')).toEqual(s('luxe', 'vitrina'))
    expect(nextSites.removed(s('luxe'), 'deals')).toEqual(s('luxe'))
  })
})

describe('billableSites (patches/0265)', () => {
  it('keeps only live APPROVED sites: billing starts at approval', async () => {
    const { billableSites } = await import('./addons')
    const rows = [
      { style: 'luxe', approval: 'approved', deleted_at: null },
      { style: 'luxe', approval: 'pending', deleted_at: null },
      { style: 'gala', approval: 'declined', deleted_at: null },
      { style: 'gala', approval: 'approved', deleted_at: '2026-12-16T00:00:00Z' },
    ]
    expect(billableSites(rows)).toEqual([rows[0]])
  })
})

describe('wantedAddonItems — sales channels (patches/0275)', () => {
  const WITH_CHANNEL: AddonPriceRow[] = [
    ...PRICES,
    { code: 'channel', amount_monthly: '25', stripe_price_monthly_id: 'price_ch_m', stripe_price_yearly_id: 'price_ch_y' },
  ]
  it('channel × every connected channel (none included), with or without websites', () => {
    expect(wantedAddonItems({ sites: [], channels: 2, prices: WITH_CHANNEL, interval: 'month', comp: false })).toEqual([
      { code: 'channel', quantity: 2, priceId: 'price_ch_m', unitCents: 2500 },
    ])
    expect(wantedAddonItems({ sites: [{ style: 'luxe' }], channels: 1, prices: WITH_CHANNEL, interval: 'year', comp: false })).toEqual([
      { code: 'channel', quantity: 1, priceId: 'price_ch_y', unitCents: 30000 },
      { code: 'website', quantity: 1, priceId: 'price_web_y', unitCents: 24000 },
    ])
  })
  it('a complimentary store pays nothing; no channel and no site = nothing', () => {
    expect(wantedAddonItems({ sites: [], channels: 3, prices: WITH_CHANNEL, interval: 'month', comp: true })).toEqual([])
    expect(wantedAddonItems({ sites: [], channels: 0, prices: WITH_CHANNEL, interval: 'month', comp: false })).toEqual([])
  })
  it('a channel unpriced on Admin bills nothing', () => {
    expect(wantedAddonItems({ sites: [], channels: 2, prices: PRICES, interval: 'month', comp: false })).toEqual([])
  })
  it('a plan that includes the channels (Chain, patches/0286) bills none; websites still billed', () => {
    expect(
      wantedAddonItems({ sites: [], channels: 2, channelsIncluded: true, prices: WITH_CHANNEL, interval: 'month', comp: false }),
    ).toEqual([])
    expect(
      wantedAddonItems({ sites: [{ style: 'luxe' }], channels: 1, channelsIncluded: true, prices: WITH_CHANNEL, interval: 'month', comp: false }),
    ).toEqual([{ code: 'website', quantity: 1, priceId: 'price_web_m', unitCents: 2000 }])
    expect(planIncludesChannels(['pawn', 'channel_sync_included'])).toBe(true)
    expect(planIncludesChannels(['pawn'])).toBe(false)
    expect(planIncludesChannels(null)).toBe(false)
  })
})

describe('wantedAddonItems — extra users (rule 76)', () => {
  const WITH_USER: AddonPriceRow[] = [
    ...PRICES,
    { code: 'extra_user', amount_monthly: '10', stripe_price_monthly_id: 'price_eu_m', stripe_price_yearly_id: 'price_eu_y' },
  ]
  it('extra_user × the users above the plan, even with no website or channel', () => {
    expect(wantedAddonItems({ sites: [], extraUsers: 2, prices: WITH_USER, interval: 'month', comp: false })).toEqual([
      { code: 'extra_user', quantity: 2, priceId: 'price_eu_m', unitCents: 1000 },
    ])
  })
  it('yearly = 12 × monthly', () => {
    expect(wantedAddonItems({ sites: [], extraUsers: 1, prices: WITH_USER, interval: 'year', comp: false })).toEqual([
      { code: 'extra_user', quantity: 1, priceId: 'price_eu_y', unitCents: 12000 },
    ])
  })
  it('comp pays for nobody; not priced = nothing billed', () => {
    expect(wantedAddonItems({ sites: [], extraUsers: 3, prices: WITH_USER, interval: 'month', comp: true })).toEqual([])
    expect(wantedAddonItems({ sites: [], extraUsers: 3, prices: PRICES, interval: 'month', comp: false })).toEqual([])
  })
  it('a new extra user bills more (Stripe first)', () => {
    const before = wantedAddonItems({ sites: [], extraUsers: 0, prices: WITH_USER, interval: 'month', comp: false })
    const after = wantedAddonItems({ sites: [], extraUsers: 1, prices: WITH_USER, interval: 'month', comp: false })
    expect(decideChange({ before, after, eligibility: { kind: 'billable', trial: false } })).toEqual({ ok: true, order: 'stripe_first' })
    expect(decideChange({ before, after, eligibility: { kind: 'refused', reason: 'billing_required' } })).toEqual({ ok: false, error: 'billing_required' })
  })
})

describe('wantedAddonItems — extra locations (rule 76)', () => {
  const WITH_LOCATION: AddonPriceRow[] = [
    ...PRICES,
    { code: 'extra_location', amount_monthly: '69', stripe_price_monthly_id: 'price_el_m', stripe_price_yearly_id: 'price_el_y' },
  ]
  it('extra_location × the locations above the plan, alone or with other items', () => {
    expect(wantedAddonItems({ sites: [], extraLocations: 2, prices: WITH_LOCATION, interval: 'month', comp: false })).toEqual([
      { code: 'extra_location', quantity: 2, priceId: 'price_el_m', unitCents: 6900 },
    ])
    expect(wantedAddonItems({ sites: [], extraLocations: 1, prices: WITH_LOCATION, interval: 'year', comp: false })).toEqual([
      { code: 'extra_location', quantity: 1, priceId: 'price_el_y', unitCents: 82800 },
    ])
  })
  it('comp pays for none; not priced = nothing billed', () => {
    expect(wantedAddonItems({ sites: [], extraLocations: 3, prices: WITH_LOCATION, interval: 'month', comp: true })).toEqual([])
    expect(wantedAddonItems({ sites: [], extraLocations: 3, prices: PRICES, interval: 'month', comp: false })).toEqual([])
  })
})
