/**
 * The Websites add-on on a shop's Sol subscription (patches/0257; plan
 * docs/superpowers/plans/2026-12-16-website-addon-billing.md + Eddy's answers
 * of 2026-12-15). Pure — the Stripe and database side is addons-server.ts.
 *
 * - Items, not one per site: `website` × the shop's live approved sites —
 *   EVERY website is billed (Eddy, 2026-12-16: "we are going to charge for
 *   the use of the API"; the first-website-included rule is gone, only Sol's
 *   own online store /s/<slug> is free) — and `style:<slug>` × the live sites
 *   on that premium style. Only codes priced
 *   above 0 in `billing_addon_prices` are billed; a complimentary shop is
 *   billed nothing (`wantedAddonItems`).
 * - The item's price follows the subscription's interval: the monthly Price,
 *   or the yearly one (12 × monthly) on a yearly plan.
 * - NO proration (Eddy, 2026-12-15): every change goes to Stripe with
 *   `proration_behavior: 'none'` — nothing is charged at once, the card is not
 *   tried; a new site or premium style is on the NEXT bill, a removed one is
 *   gone from it. A declined card is found at that bill (dunning).
 * - An existing item keeps the Price it is on while the interval matches
 *   (a price change reaches subscribers only when Sol's admin moves them).
 * - Who may ADD (`addonEligibility`): an active or trialing subscription, or
 *   a complimentary shop. Removing is never refused.
 */

import { amountToCents } from './addon-money'

export const ADDON_WEBSITE = 'website'
/**
 * A connected sales channel — Shopify or WooCommerce (patches/0275; plan
 * 2026-12-16 decision 4): `channel` × the shop's connected channels, every
 * one billed (no channel is included with the plan). Same writer, same rules
 * (comp = nothing, no proration).
 */
export const ADDON_CHANNEL = 'channel'

/**
 * A user above what the store's plan includes (rule 76; plan-users.ts):
 * `extra_user` × (plan users − the plan's `max_users`). Same writer, same rules
 * (comp = nothing, no proration). Not priced = not sold: the plan's number is
 * then a hard limit (`seatDecision`).
 */
export const ADDON_EXTRA_USER = 'extra_user'

/**
 * A location above what the store's plan includes (rule 76; plan-locations.ts):
 * `extra_location` × (active locations − the plan's `max_locations`). Same
 * writer, same rules (comp = nothing, no proration). Not priced = not sold:
 * the plan's number is then a hard limit (`locationDecision`).
 */
export const ADDON_EXTRA_LOCATION = 'extra_location'

/**
 * Two-way texting (rule 77 + rule 80; Eddy, 2026-12-17: $29 a month, WhatsApp
 * included): ONE item while the store has the Text inbox on OR its WhatsApp
 * connected. Same writer, same rules (comp = nothing, no proration). Not
 * priced = not billed (the switches still work).
 */
export const ADDON_TWO_WAY = 'two_way_texting'

/**
 * AI phone answering through Retell (patches/0317; Eddy, 2026-12-18: a paid
 * add-on, price set later): ONE item while the store's switch
 * `tenants.has_voice_answering` is on. Same writer, same rules. Not priced =
 * not billed (the switch still works).
 */
export const ADDON_VOICE = 'voice_answering'

/** Is two-way texting on? The Text inbox switch, or a CONNECTED WhatsApp number (a setup link still open is not). */
export function twoWayOn(textInboxEnabled: boolean, whatsappStatus: string | null): boolean {
  return textInboxEnabled || whatsappStatus === 'connected'
}

/** The plan feature that includes Shopify / WooCommerce (Chain, patches/0286). */
export const PLAN_FEATURE_CHANNELS_INCLUDED = 'channel_sync_included'

/** Does this plan feature list include the channels? */
export function planIncludesChannels(features: unknown): boolean {
  return Array.isArray(features) && features.includes(PLAN_FEATURE_CHANNELS_INCLUDED)
}
/** `price.metadata.sol_kind` of an add-on Price — never 'plan' (planItemOf). */
export const SOL_KIND_ADDON = 'addon'

export type AddonInterval = 'month' | 'year'

export type AddonPriceRow = {
  code: string
  amount_monthly: number | string
  stripe_price_monthly_id: string | null
  stripe_price_yearly_id: string | null
}

/** A live (not deleted) site Sol APPROVED (patches/0265), as billing sees it. */
export type BillableSite = { style: string }

/**
 * The sites billing counts: live and APPROVED by Sol (patches/0265; Eddy,
 * 2026-12-16: a site's billing starts at approval). A site waiting for Sol, or
 * declined / withdrawn, is never billed. Every reader that bills or predicts a
 * bill goes through this — never count the raw rows.
 */
export function billableSites<T extends { style: string; approval: string; deleted_at?: string | null }>(
  rows: readonly T[],
): T[] {
  return rows.filter((r) => r.approval === 'approved' && !r.deleted_at)
}

export type WantedItem = {
  code: string
  quantity: number
  /** The Price for the subscription's interval; null = not on Stripe yet (sync the prices). */
  priceId: string | null
  /** Per unit, per interval (12 × monthly on a yearly plan). */
  unitCents: number
}

/** The billing code of a style's price — the same as styles.ts `styleAddonCode`. */
export function styleCode(style: string): string {
  return `style:${style}`
}

export class AddonPriceError extends Error {
  constructor(readonly code: string) {
    super(`addon_price_invalid:${code}`)
    this.name = 'AddonPriceError'
  }
}

/** How many websites pay the website price: every live approved one (none is included with the plan). */
export function billedWebsites(liveSites: number): number {
  return Math.max(0, Math.trunc(liveSites))
}

/**
 * What the shop should be billed for these sites. Sorted by code, quantity > 0
 * only. A price row the database holds in part of a cent cannot be billed
 * safely: it throws (`AddonPriceError`) rather than guess.
 */
export function wantedAddonItems(args: {
  sites: readonly BillableSite[]
  prices: readonly AddonPriceRow[]
  interval: AddonInterval
  comp: boolean
  /** Connected sales channels (patches/0275); omitted = none. */
  channels?: number
  /** The plan includes the channels (feature `channel_sync_included`, Chain — patches/0286): none billed. */
  channelsIncluded?: boolean
  /** Users above the plan (`extraUsersFor`, plan-users.ts); omitted = none. */
  extraUsers?: number
  /** Locations above the plan (`extraLocationsFor`, plan-locations.ts); omitted = none. */
  extraLocations?: number
  /** Two-way texting is on (Text inbox on or WhatsApp connected); omitted = off. */
  twoWay?: boolean
  /** AI phone answering is on (tenants.has_voice_answering); omitted = off. */
  voice?: boolean
}): WantedItem[] {
  const channels = args.channelsIncluded ? 0 : Math.max(0, Math.trunc(args.channels ?? 0))
  const extraUsers = Math.max(0, Math.trunc(args.extraUsers ?? 0))
  const extraLocations = Math.max(0, Math.trunc(args.extraLocations ?? 0))
  const twoWay = args.twoWay === true ? 1 : 0
  const voice = args.voice === true ? 1 : 0
  if (args.comp || (args.sites.length === 0 && channels === 0 && extraUsers === 0 && extraLocations === 0 && twoWay === 0 && voice === 0)) {
    return []
  }
  const count = new Map<string, number>()
  count.set(ADDON_WEBSITE, billedWebsites(args.sites.length))
  count.set(ADDON_CHANNEL, channels)
  count.set(ADDON_EXTRA_USER, extraUsers)
  count.set(ADDON_EXTRA_LOCATION, extraLocations)
  count.set(ADDON_TWO_WAY, twoWay)
  count.set(ADDON_VOICE, voice)
  for (const s of args.sites) count.set(styleCode(s.style), (count.get(styleCode(s.style)) ?? 0) + 1)

  const out: WantedItem[] = []
  for (const p of args.prices) {
    const quantity = count.get(p.code) ?? 0
    if (quantity === 0) continue
    const cents = amountToCents(p.amount_monthly)
    if (cents === null) throw new AddonPriceError(p.code)
    if (cents === 0) continue
    out.push({
      code: p.code,
      quantity,
      priceId: args.interval === 'year' ? p.stripe_price_yearly_id : p.stripe_price_monthly_id,
      unitCents: args.interval === 'year' ? cents * 12 : cents,
    })
  }
  return out.sort((a, b) => a.code.localeCompare(b.code))
}

/** The live sites after one change (what `changeSitesWithBilling` bills next). */
export const nextSites = {
  added: (sites: readonly BillableSite[], style: string): BillableSite[] => [...sites, { style }],
  /** One site on `from` moves to `to` (sites hold no id here: any one of that style is the same to billing). */
  restyled: (sites: readonly BillableSite[], from: string, to: string): BillableSite[] => {
    const out = [...sites]
    const at = out.findIndex((s) => s.style === from)
    if (at >= 0) out.splice(at, 1, { style: to })
    else out.push({ style: to })
    return out
  },
  removed: (sites: readonly BillableSite[], style: string): BillableSite[] => {
    const out = [...sites]
    const at = out.findIndex((s) => s.style === style)
    if (at >= 0) out.splice(at, 1)
    return out
  },
}

/** The change bills MORE: some code's quantity goes up (or appears). */
export function isIncrease(before: readonly WantedItem[], after: readonly WantedItem[]): boolean {
  const was = new Map(before.map((w) => [w.code, w.quantity]))
  return after.some((w) => w.quantity > (was.get(w.code) ?? 0))
}

/** Per-interval cents of the items: what the shop pays for websites each bill. */
export function addonTotalCents(items: readonly WantedItem[]): number {
  return items.reduce((sum, w) => sum + w.unitCents * w.quantity, 0)
}

// ── Eligibility ─────────────────────────────────────────────────────────

export type SubscriptionState = {
  status: string
  stripeSubscriptionId: string | null
} | null

export type Eligibility =
  /** Websites are free for this shop: nothing goes to Stripe. */
  | { kind: 'comp' }
  /** Add-ons may be added; they go on the subscription. */
  | { kind: 'billable'; trial: boolean }
  /** May not ADD anything billed (removing still works). */
  | { kind: 'refused'; reason: 'billing_required' }

const BILLABLE = new Set(['active', 'trialing'])

/**
 * Who may add a billed site or premium style. Comp wins; then an active or
 * trialing subscription that is on Stripe. past_due, unpaid, incomplete,
 * incomplete_expired, cancelled, a subscription Sol set by hand (no Stripe id)
 * or none at all: refused (`billing_required`).
 */
export function addonEligibility(sub: SubscriptionState, comp: boolean): Eligibility {
  if (comp) return { kind: 'comp' }
  if (!sub || !sub.stripeSubscriptionId || !BILLABLE.has(sub.status)) {
    return { kind: 'refused', reason: 'billing_required' }
  }
  return { kind: 'billable', trial: sub.status === 'trialing' }
}

/** A subscription whose items can still be changed on Stripe (to remove items, even when adding is refused). */
export function subscriptionEditable(sub: SubscriptionState): boolean {
  return !!sub?.stripeSubscriptionId && sub.status !== 'cancelled' && sub.status !== 'incomplete_expired'
}

/**
 * Whether a change of sites may go ahead, and in which order.
 * - Nothing billed more → allowed whatever the subscription (`db_first`:
 *   the site is written, then Stripe follows; a Stripe failure never undoes
 *   a removal — the nightly reconcile retries it).
 * - Billed more → refused unless eligible; comp → `db_first` (nothing to bill);
 *   billable → `stripe_first` (Stripe takes the new items, THEN Sol writes the
 *   site, so Sol never shows a billed site Stripe does not bill). A wanted
 *   item with no Stripe Price → `addon_not_ready`.
 */
export type ChangeDecision =
  | { ok: true; order: 'db_first' | 'stripe_first' }
  | { ok: false; error: 'billing_required' | 'addon_not_ready' }

export function decideChange(args: {
  before: readonly WantedItem[]
  after: readonly WantedItem[]
  eligibility: Eligibility
}): ChangeDecision {
  if (!isIncrease(args.before, args.after)) return { ok: true, order: 'db_first' }
  if (args.eligibility.kind === 'comp') return { ok: true, order: 'db_first' }
  if (args.eligibility.kind === 'refused') return { ok: false, error: args.eligibility.reason }
  if (args.after.some((w) => !w.priceId)) return { ok: false, error: 'addon_not_ready' }
  return { ok: true, order: 'stripe_first' }
}

// ── What Stripe has, and what to change ─────────────────────────────────

export type StripeItemLike = {
  id: string
  quantity?: number | null
  metadata?: Record<string, string> | null
  price: {
    id: string
    metadata?: Record<string, string> | null
    recurring?: { interval: 'day' | 'week' | 'month' | 'year' } | null
  }
}

export type CurrentAddonItem = {
  itemId: string
  code: string
  priceId: string
  quantity: number
  interval: string | null
}

/**
 * The add-on items of a subscription: an item whose Price says
 * `sol_kind: 'addon'` (code in `sol_addon_code`), or — a Price that lost its
 * marker — whose item carries `sol_addon_code`. The plan item and anything
 * else are never touched.
 */
export function addonItemsOf(items: readonly StripeItemLike[]): CurrentAddonItem[] {
  const out: CurrentAddonItem[] = []
  for (const i of items) {
    const pm = i.price?.metadata ?? {}
    const code =
      pm.sol_kind === SOL_KIND_ADDON && pm.sol_addon_code
        ? pm.sol_addon_code
        : !pm.sol_kind && i.metadata?.sol_addon_code
          ? i.metadata.sol_addon_code
          : null
    if (!code) continue
    out.push({
      itemId: i.id,
      code,
      priceId: i.price.id,
      quantity: i.quantity ?? 1,
      interval: i.price.recurring?.interval ?? null,
    })
  }
  return out
}

export type ItemOp =
  | { kind: 'add'; code: string; priceId: string; quantity: number }
  | { kind: 'set'; code: string; itemId: string; quantity: number; priceId?: string }
  | { kind: 'remove'; code: string; itemId: string }

export class AddonNotReadyError extends Error {
  constructor(readonly codes: string[]) {
    super(`addon_not_ready:${codes.join(',')}`)
    this.name = 'AddonNotReadyError'
  }
}

/**
 * The item changes that turn `current` into `wanted`. An existing item keeps
 * its Price when its interval is the subscription's (grandfathered); on the
 * wrong interval (the plan changed cycle) it moves to the code's Price for the
 * right one. A second item of the same code is removed. Throws
 * `AddonNotReadyError` when an item must be added / moved and the code has no
 * Stripe Price for the interval.
 *
 * `moveToCurrent` (only "Move subscribers to the new price" on Admin >
 * Websites billing): an item on an older Price of its code moves to the
 * current one — from the next bill, no proration like every change.
 */
export function itemChanges(
  wanted: readonly WantedItem[],
  current: readonly CurrentAddonItem[],
  interval: AddonInterval,
  opts: { moveToCurrent?: boolean } = {},
): ItemOp[] {
  const ops: ItemOp[] = []
  const missing: string[] = []
  const seen = new Set<string>()
  const wantedBy = new Map(wanted.map((w) => [w.code, w]))

  for (const c of current) {
    const w = wantedBy.get(c.code)
    if (!w || seen.has(c.code)) {
      ops.push({ kind: 'remove', code: c.code, itemId: c.itemId })
      continue
    }
    seen.add(c.code)
    if (c.interval !== interval || (opts.moveToCurrent && c.priceId !== w.priceId)) {
      if (!w.priceId) missing.push(c.code)
      else ops.push({ kind: 'set', code: c.code, itemId: c.itemId, quantity: w.quantity, priceId: w.priceId })
    } else if (c.quantity !== w.quantity) {
      ops.push({ kind: 'set', code: c.code, itemId: c.itemId, quantity: w.quantity })
    }
  }
  for (const w of wanted) {
    if (seen.has(w.code)) continue
    if (!w.priceId) missing.push(w.code)
    else ops.push({ kind: 'add', code: w.code, priceId: w.priceId, quantity: w.quantity })
  }
  if (missing.length) throw new AddonNotReadyError(missing.sort())
  return ops
}

/**
 * Only the changes that bill LESS — for a shop that may not add (past due,
 * unpaid…): an item above what is wanted goes down to it (or away); nothing is
 * added, raised or moved to another Price. Never throws: a removal needs no Price.
 */
export function shrinkOps(wanted: readonly WantedItem[], current: readonly CurrentAddonItem[]): ItemOp[] {
  const ops: ItemOp[] = []
  const seen = new Set<string>()
  const wantedQty = new Map(wanted.map((w) => [w.code, w.quantity]))
  for (const c of current) {
    const q = seen.has(c.code) ? 0 : (wantedQty.get(c.code) ?? 0)
    seen.add(c.code)
    if (q === 0) ops.push({ kind: 'remove', code: c.code, itemId: c.itemId })
    else if (q < c.quantity) ops.push({ kind: 'set', code: c.code, itemId: c.itemId, quantity: q })
  }
  return ops
}

/**
 * The ONE request body of a change: every op on the subscription in one call
 * (Stripe applies it whole or not at all), `proration_behavior: 'none'`.
 */
export function itemChangesBody(ops: readonly ItemOp[]): Record<string, string | number | boolean> {
  const body: Record<string, string | number | boolean> = { proration_behavior: 'none' }
  ops.forEach((o, i) => {
    const k = `items[${i}]`
    if (o.kind === 'add') {
      body[`${k}[price]`] = o.priceId
      body[`${k}[quantity]`] = o.quantity
      body[`${k}[metadata][sol_addon_code]`] = o.code
    } else if (o.kind === 'set') {
      body[`${k}[id]`] = o.itemId
      body[`${k}[quantity]`] = o.quantity
      if (o.priceId) body[`${k}[price]`] = o.priceId
    } else {
      body[`${k}[id]`] = o.itemId
      body[`${k}[deleted]`] = true
    }
  })
  return body
}

/**
 * Item changes for a PLAN change to `interval`: every add-on item on another
 * interval moves to its code's Price for the new one (Stripe refuses a
 * subscription with mixed intervals), quantity unchanged. Sent in the SAME
 * request as the plan item. Throws `AddonNotReadyError` for a code with no
 * Price for that interval.
 */
export function intervalSwapOps(
  current: readonly CurrentAddonItem[],
  prices: readonly AddonPriceRow[],
  interval: AddonInterval,
): ItemOp[] {
  const ops: ItemOp[] = []
  const missing: string[] = []
  for (const c of current) {
    if (c.interval === interval) continue
    const p = prices.find((x) => x.code === c.code)
    const priceId = p ? (interval === 'year' ? p.stripe_price_yearly_id : p.stripe_price_monthly_id) : null
    if (!priceId) missing.push(c.code)
    else ops.push({ kind: 'set', code: c.code, itemId: c.itemId, quantity: c.quantity, priceId })
  }
  if (missing.length) throw new AddonNotReadyError(missing.sort())
  return ops
}
