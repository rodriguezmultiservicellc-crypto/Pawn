import 'server-only'

/**
 * The Websites add-on, Stripe and database side (patches/0257). Pure rules in
 * ./addons.ts. Service role: call only after the owner check (Settings →
 * Websites), requireSuperAdmin (admin) or the cron / webhook secret.
 *
 * THE ONE WRITER of add-on items is `syncShopAddons(tenantId)`: it reads what
 * the shop should be billed (live sites × Sol's prices, comp, the subscription
 * from Stripe itself), compares it with the add-on items on Stripe RIGHT NOW,
 * and sends the difference in ONE request (`proration_behavior: 'none'` —
 * nothing charged at once). The plan item is never sent. It is idempotent:
 * run it twice, the second finds nothing to do. `tenant_addon_items` is only a
 * mirror of what Stripe answered.
 *
 * A site change goes through `changeSitesWithBilling` (Settings → Websites),
 * which decides the order (`decideChange`):
 * - it bills MORE → refused unless the shop may add; then Stripe FIRST with
 *   the sites as they will be, THEN the site is written (Stripe refuses = the
 *   site is not written); if the write fails, Stripe is put back from the
 *   database at once. So Sol never shows a billed site Stripe does not bill.
 * - it bills the same or LESS → the site is written first, then Stripe
 *   follows; a Stripe failure is logged and audited, never undoes a removal,
 *   and the nightly `reconcileAddons` retries it.
 * After a successful change Stripe is synced once more from the database (two
 * owners adding at the same moment end on the right quantity).
 *
 * Admin > Websites billing: `saveAddonPrice` (one price, Stripe first) and
 * `moveAddonSubscribers` (items on an older Price move to the current one,
 * through `syncShopAddons` like everything else).
 */

import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit, logPlatformAudit } from '@/lib/audit'
import {
  activatePrice,
  createProduct,
  createRecurringPrice,
  deactivatePrice,
  idempotencyKeyFor,
  listAllProducts,
  listPricesForProduct,
  retrieveSubscription,
  updateProduct,
  updateSubscriptionItems,
  type StripePrice,
  type StripeProduct,
  type StripeSubscription,
} from '@/lib/stripe/saas'
import { amountToCents, centsForInterval, centsToAmount, parseAdminAmount } from './addon-money'
import {
  ADDON_CHANNEL,
  ADDON_EXTRA_LOCATION,
  ADDON_EXTRA_USER,
  ADDON_TWO_WAY,
  ADDON_VOICE,
  ADDON_WEBSITE,
  addonEligibility,
  addonItemsOf,
  billableSites,
  AddonNotReadyError,
  AddonPriceError,
  decideChange,
  itemChanges,
  itemChangesBody,
  planIncludesChannels,
  shrinkOps,
  SOL_KIND_ADDON,
  subscriptionEditable,
  twoWayOn,
  wantedAddonItems,
  type AddonInterval,
  type AddonPriceRow,
  type BillableSite,
  type Eligibility,
  type ItemOp,
  type SubscriptionState,
  type WantedItem,
} from './addons'
import { PlanItemError, planItemOf } from './plan-item'
import { loadExtraUsers } from './plan-users-read'
import { loadExtraLocations } from './plan-locations-read'
import type { WebsiteBillingView } from '@/lib/storefront/website-billing'

type Admin = ReturnType<typeof createAdminClient>

// ── Reads ───────────────────────────────────────────────────────────────

export type AddonBillingState = {
  comp: boolean
  subscription: SubscriptionState
  /** From tenant_subscriptions.billing_cycle — what the screen shows; the sync reads Stripe's own. */
  interval: AddonInterval
  eligibility: Eligibility
  prices: AddonPriceRow[]
  sites: BillableSite[]
  /** Connected sales channels — Shopify / WooCommerce, anything but disconnected (patches/0275). */
  channels: number
  /** The store's plan includes the channels (Chain, patches/0286): none billed. */
  channelsIncluded: boolean
  /**
   * Plan users above what the plan includes (rule 76, plan-users-read.ts) —
   * of this store AND its branches when it is a chain HQ. 0 for comp.
   */
  extraUsers: number
  /** Locations above what the plan includes (rule 76, plan-locations-read.ts) — counted on the chain HQ. 0 for comp. */
  extraLocations: number
  /** Two-way texting is on: the Text inbox, or WhatsApp connected (rule 80). */
  twoWay: boolean
  /** AI phone answering is on (tenants.has_voice_answering, patches/0317). */
  voice: boolean
}

/** Everything billing needs about a shop. A failed read throws (rule 53). */
export async function loadAddonState(tenantId: string, admin: Admin = createAdminClient()): Promise<AddonBillingState> {
  const [tenant, sub, prices, sites, channels, inbox, whatsapp] = await Promise.all([
    admin.from('tenants').select('website_billing_comp, parent_tenant_id, has_voice_answering').eq('id', tenantId).maybeSingle(),
    admin
      .from('tenant_subscriptions')
      .select('status, stripe_subscription_id, billing_cycle, plan:subscription_plans(features)')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    admin.from('billing_addon_prices').select('code, amount_monthly, stripe_price_monthly_id, stripe_price_yearly_id'),
    admin.from('storefront_sites').select('style, approval').eq('tenant_id', tenantId).is('deleted_at', null),
    admin
      .from('sales_channels')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .neq('status', 'disconnected'),
    admin.from('settings').select('text_inbox_enabled').eq('tenant_id', tenantId).maybeSingle(),
    admin.from('whatsapp_connections').select('status').eq('tenant_id', tenantId).maybeSingle(),
  ])
  const failed = tenant.error ?? sub.error ?? prices.error ?? sites.error ?? channels.error ?? inbox.error ?? whatsapp.error
  if (failed) throw new Error(`addon state: ${failed.message}`)
  if (!tenant.data) throw new Error('addon state: tenant not found')
  const comp = !!tenant.data.website_billing_comp
  const billsItself = !comp && !tenant.data.parent_tenant_id
  // A branch's users and locations are billed on its chain HQ's subscription.
  const [extraUsers, extraLocations] = billsItself
    ? await Promise.all([loadExtraUsers(tenantId, admin), loadExtraLocations(tenantId, admin)])
    : [0, 0]
  const subscription: SubscriptionState = sub.data
    ? { status: sub.data.status, stripeSubscriptionId: sub.data.stripe_subscription_id }
    : null
  return {
    comp,
    subscription,
    interval: sub.data?.billing_cycle === 'yearly' ? 'year' : 'month',
    eligibility: addonEligibility(subscription, comp),
    prices: prices.data ?? [],
    // Only APPROVED sites are billed (patches/0265): billing starts at approval.
    sites: billableSites(sites.data ?? []).map((s) => ({ style: s.style })),
    channels: channels.count ?? 0,
    channelsIncluded: planIncludesChannels(
      (sub.data?.plan as { features?: unknown } | null | undefined)?.features,
    ),
    extraUsers,
    extraLocations,
    twoWay: twoWayOn(inbox.data?.text_inbox_enabled === true, whatsapp.data?.status ?? null),
    voice: tenant.data.has_voice_answering === true,
  }
}

/** What Settings → Websites shows about billing (display only; the actions decide again). */
export async function loadWebsiteBillingView(tenantId: string): Promise<WebsiteBillingView> {
  const state = await loadAddonState(tenantId)
  const row = state.prices.find((p) => p.code === ADDON_WEBSITE)
  const monthly = row ? amountToCents(row.amount_monthly) : null
  return {
    status: state.eligibility.kind,
    trial: state.eligibility.kind === 'billable' && state.eligibility.trial,
    interval: state.interval,
    websiteCents: monthly ? centsForInterval(monthly, state.interval) : null,
  }
}

// ── The one writer ──────────────────────────────────────────────────────

export type SyncOutcome =
  /** No subscription whose items can change (none, set by hand, ended): nothing on Stripe to do. */
  | { status: 'no_subscription' }
  | { status: 'unchanged' }
  | { status: 'applied'; ops: ItemOp[] }
  /** A code to add has no Stripe Price for the interval (sync the prices first). */
  | { status: 'not_ready'; codes: string[] }
  | { status: 'failed'; error: string }

/** What one op does, for the audit row: codes, quantities, cents, Stripe ids. */
function auditOps(ops: readonly ItemOp[], wanted: readonly WantedItem[]) {
  const cents = new Map(wanted.map((w) => [w.code, w.unitCents]))
  return ops.map((o) => ({
    ...o,
    unit_cents: o.kind === 'remove' ? null : (cents.get(o.code) ?? null),
  }))
}

/**
 * Make the shop's add-on items on Stripe what Sol says they should be.
 * `sites` = the sites as they WILL be (a change about to be written);
 * omitted = the live sites in the database. A shop that may not add (past due,
 * unpaid…) only gets items lowered or removed (`shrinkOps`). Never throws for
 * Stripe or the database: the outcome says what happened, and a failure is
 * audited (`website_addon_sync_failed`).
 */
export async function syncShopAddons(
  tenantId: string,
  opts: {
    sites?: readonly BillableSite[]
    /** Connected channels as they WILL be (a connect / disconnect about to be written); omitted = the database's. */
    channels?: number
    /** Users above the plan as they WILL be (a member about to be added / removed); omitted = the database's. */
    extraUsers?: number
    /** Locations above the plan as they WILL be (a store about to be added / closed); omitted = the database's. */
    extraLocations?: number
    /** Two-way texting as it WILL be (a switch about to be turned on / off); omitted = the database's. */
    twoWay?: boolean
    /** AI phone answering as it WILL be (the switch about to be turned on / off); omitted = the database's. */
    voice?: boolean
    actorId?: string | null
    reason: string
    /** Items on an older Price of their code move to the current one (Admin > Websites billing only). */
    movePrices?: boolean
  },
): Promise<SyncOutcome> {
  const admin = createAdminClient()
  const fail = async (error: string): Promise<SyncOutcome> => {
    console.error('[website-addons] sync', tenantId, opts.reason, error)
    await logAudit({
      tenantId,
      userId: opts.actorId ?? null,
      action: 'website_addon_sync_failed',
      tableName: 'tenant_addon_items',
      recordId: tenantId,
      changes: { reason: opts.reason, error: error.slice(0, 300) },
    })
    return { status: 'failed', error }
  }

  let state: AddonBillingState
  try {
    state = await loadAddonState(tenantId, admin)
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'state_read')
  }
  if (!subscriptionEditable(state.subscription)) return { status: 'no_subscription' }
  const subscriptionId = state.subscription!.stripeSubscriptionId!

  let sub: StripeSubscription
  let interval: AddonInterval
  try {
    sub = await retrieveSubscription(subscriptionId)
    const { data: planProducts, error } = await admin.from('subscription_plans').select('stripe_product_id')
    if (error) throw new Error(`plan products: ${error.message}`)
    const plan = planItemOf(sub, (planProducts ?? []).map((p) => p.stripe_product_id))
    interval = plan.price.recurring?.interval === 'year' ? 'year' : 'month'
  } catch (e) {
    return fail(e instanceof PlanItemError ? `${e.code}:${e.itemIds.join(',')}` : e instanceof Error ? e.message : 'stripe_read')
  }

  let wanted: WantedItem[]
  let ops: ItemOp[]
  const current = addonItemsOf(sub.items?.data ?? [])
  try {
    wanted = wantedAddonItems({
      sites: opts.sites ?? state.sites,
      channels: opts.channels ?? state.channels,
      channelsIncluded: state.channelsIncluded,
      extraUsers: opts.extraUsers ?? state.extraUsers,
      extraLocations: opts.extraLocations ?? state.extraLocations,
      twoWay: opts.twoWay ?? state.twoWay,
      voice: opts.voice ?? state.voice,
      prices: state.prices,
      interval,
      comp: state.comp,
    })
    ops =
      state.eligibility.kind === 'refused'
        ? shrinkOps(wanted, current)
        : itemChanges(wanted, current, interval, { moveToCurrent: opts.movePrices === true })
  } catch (e) {
    if (e instanceof AddonNotReadyError) return { status: 'not_ready', codes: e.codes }
    return fail(e instanceof AddonPriceError ? e.message : e instanceof Error ? e.message : 'plan')
  }

  if (ops.length === 0) {
    await mirror(admin, tenantId, state.prices, sub)
    return { status: 'unchanged' }
  }

  const body = itemChangesBody(ops)
  let updated: StripeSubscription
  try {
    updated = await updateSubscriptionItems({
      subscriptionId,
      body,
      // One key per run. NOT derived from the change alone: add → remove →
      // add again within 24 hours starts from the same Stripe state with the
      // same body, and Stripe would replay the first add's answer without
      // adding anything. A run is safe to repeat because it sends absolute
      // quantities computed from what Stripe holds at that moment: a run whose
      // answer was lost is followed by one that finds the item and does nothing.
      idempotencyKey: idempotencyKeyFor(`sol_addons_${tenantId}`, {
        subscription: subscriptionId,
        run: randomUUID(),
        body: JSON.stringify(body),
      }),
    })
  } catch (e) {
    return fail(`stripe_update: ${e instanceof Error ? e.message : 'unknown'}`)
  }

  await mirror(admin, tenantId, state.prices, updated)
  await logAudit({
    tenantId,
    userId: opts.actorId ?? null,
    action: 'website_addon_sync',
    tableName: 'tenant_addon_items',
    recordId: tenantId,
    changes: {
      reason: opts.reason,
      stripe_subscription_id: subscriptionId,
      interval,
      proration_behavior: 'none',
      eligibility: state.eligibility.kind,
      ops: auditOps(ops, wanted),
    },
  })
  return { status: 'applied', ops }
}

/**
 * tenant_addon_items = what Stripe answered (only codes Sol prices — the FK).
 * A code no longer on Stripe stays as quantity 0. Only a cache: a failure is
 * logged, never fails the change (the next sync writes it again).
 */
async function mirror(admin: Admin, tenantId: string, prices: readonly AddonPriceRow[], sub: StripeSubscription) {
  const onStripe = new Map(addonItemsOf(sub.items?.data ?? []).map((i) => [i.code, i]))
  const { data: had, error: readErr } = await admin.from('tenant_addon_items').select('code').eq('tenant_id', tenantId)
  if (readErr) {
    console.error('[website-addons] mirror read', tenantId, readErr.message)
    return
  }
  const known = new Set(prices.map((p) => p.code))
  const codes = new Set([...(had ?? []).map((r) => r.code), ...onStripe.keys()].filter((c) => known.has(c)))
  if (codes.size === 0) return
  const now = new Date().toISOString()
  const rows = [...codes].map((code) => {
    const i = onStripe.get(code)
    return {
      tenant_id: tenantId,
      code,
      stripe_subscription_item_id: i?.itemId ?? null,
      stripe_price_id: i?.priceId ?? null,
      quantity: i?.quantity ?? 0,
      synced_at: now,
    }
  })
  const { error } = await admin.from('tenant_addon_items').upsert(rows, { onConflict: 'tenant_id,code' })
  if (error) console.error('[website-addons] mirror write', tenantId, error.message)
}

// ── A site change (Settings → Websites) ─────────────────────────────────

export type BillingRefusal = 'billing_required' | 'addon_not_ready' | 'billing_unavailable'

/**
 * Write a website change with billing in the right order (see the header).
 * `next` = the live sites as they will be after the change; `write` does the
 * database write and answers ok / its own failure. Nothing is written when
 * billing refuses.
 */
export async function changeSitesWithBilling<R extends { ok: boolean }>(args: {
  tenantId: string
  /** null = no person (Shopify told Sol the app was uninstalled). */
  actorId: string | null
  reason: string
  next: (current: readonly BillableSite[]) => BillableSite[]
  /** A sales channel connected / disconnected (C2, patches/0275): the connected count after the change. */
  nextChannels?: (current: number) => number
  /** A plan user added / removed (rule 76, `changeUsersWithBilling`): the users above the plan after the change. */
  nextExtraUsers?: (current: number) => number
  /** A location added / closed (rule 76, `changeLocationsWithBilling`): the locations above the plan after the change. */
  nextExtraLocations?: (current: number) => number
  /** Two-way texting turned on / off (rule 80, `changeTwoWayWithBilling`): on after the change. */
  nextTwoWay?: (current: boolean) => boolean
  /** AI phone answering turned on / off (`changeVoiceWithBilling`): on after the change. */
  nextVoice?: (current: boolean) => boolean
  write: () => Promise<R>
  /**
   * The change can only take sites away (a delete): it never bills more, so
   * it is never refused — not even when billing cannot be read.
   */
  onlyRemoves?: boolean
}): Promise<R | { ok: false; error: BillingRefusal }> {
  let state: AddonBillingState
  try {
    state = await loadAddonState(args.tenantId)
  } catch (e) {
    // Billing unreadable: whether the change bills more cannot be known, so
    // only a removal goes ahead (site first; the nightly reconcile reads
    // Stripe and catches the items up). Anything else is refused.
    console.error('[website-addons] state read', args.tenantId, args.reason, e instanceof Error ? e.message : e)
    if (!args.onlyRemoves) return { ok: false, error: 'billing_unavailable' }
    const written = await args.write()
    if (written.ok) console.warn('[website-addons] site removed without billing; left to the nightly reconcile', args.tenantId, args.reason)
    return written
  }
  const nextSites = args.next(state.sites)
  const nextChannels = args.nextChannels ? Math.max(0, args.nextChannels(state.channels)) : state.channels
  const nextExtra = args.nextExtraUsers ? Math.max(0, args.nextExtraUsers(state.extraUsers)) : state.extraUsers
  const nextLocations = args.nextExtraLocations ? Math.max(0, args.nextExtraLocations(state.extraLocations)) : state.extraLocations
  const nextTwoWay = args.nextTwoWay ? args.nextTwoWay(state.twoWay) : state.twoWay
  const nextVoice = args.nextVoice ? args.nextVoice(state.voice) : state.voice
  let decision: ReturnType<typeof decideChange>
  try {
    const common = { channelsIncluded: state.channelsIncluded, prices: state.prices, interval: state.interval, comp: state.comp }
    const before = wantedAddonItems({
      ...common,
      sites: state.sites,
      channels: state.channels,
      extraUsers: state.extraUsers,
      extraLocations: state.extraLocations,
      twoWay: state.twoWay,
      voice: state.voice,
    })
    const after = wantedAddonItems({
      ...common,
      sites: nextSites,
      channels: nextChannels,
      extraUsers: nextExtra,
      extraLocations: nextLocations,
      twoWay: nextTwoWay,
      voice: nextVoice,
    })
    decision = decideChange({ before, after, eligibility: state.eligibility })
  } catch (e) {
    // A price Sol cannot bill safely (part of a cent): refuse anything that would bill it.
    console.error('[website-addons] decide', args.tenantId, e instanceof Error ? e.message : e)
    return { ok: false, error: 'addon_not_ready' }
  }
  if (!decision.ok) return { ok: false, error: decision.error }

  if (decision.order === 'stripe_first') {
    const pre = await syncShopAddons(args.tenantId, {
      sites: nextSites,
      channels: nextChannels,
      extraUsers: nextExtra,
      extraLocations: nextLocations,
      twoWay: nextTwoWay,
      voice: nextVoice,
      actorId: args.actorId,
      reason: `${args.reason}:before`,
    })
    if (pre.status === 'not_ready') return { ok: false, error: 'addon_not_ready' }
    if (pre.status === 'failed') return { ok: false, error: 'billing_unavailable' }
    if (pre.status === 'no_subscription') return { ok: false, error: 'billing_required' }
    const written = await args.write()
    // Written or not, Stripe ends on what the database holds (rollback on a
    // failed write; the right quantity after two changes at once).
    await syncShopAddons(args.tenantId, { actorId: args.actorId, reason: written.ok ? args.reason : `${args.reason}:rollback` })
    return written
  }

  const written = await args.write()
  if (written.ok) await syncShopAddons(args.tenantId, { actorId: args.actorId, reason: args.reason })
  return written
}

// ── Nightly ─────────────────────────────────────────────────────────────

export type ReconcileReport = { checked: number; applied: number; failed: number; notReady: number }

/**
 * Every shop whose Sol subscription is still on Stripe is synced again (cron
 * style-catalog, daily) — Stripe itself is read, not the mirror, so an item a
 * failed removal left there is found even when Sol never recorded it. What
 * should not be billed is removed; what a lost race left off is added — only
 * for a shop that may add (`syncShopAddons` only lowers for the others).
 * Every change it makes is an audit row (`website_addon_sync`, reason
 * `reconcile`).
 */
export async function reconcileAddons(): Promise<ReconcileReport> {
  return syncEverySubscription({ reason: 'reconcile' })
}

/** The shops whose Sol subscription is still on Stripe (items can change). */
async function editableSubscriptionTenants(): Promise<string[]> {
  const { data, error } = await createAdminClient()
    .from('tenant_subscriptions')
    .select('tenant_id, status, stripe_subscription_id')
  if (error) throw new Error(`subscriptions read: ${error.message}`)
  return [
    ...new Set(
      (data ?? [])
        .filter((s) => subscriptionEditable({ status: s.status, stripeSubscriptionId: s.stripe_subscription_id }))
        .map((s) => s.tenant_id),
    ),
  ].sort()
}

/**
 * "Move subscribers to the new price" (Admin > Websites billing): every shop
 * that may add gets its add-on items moved to the current Prices, from the
 * next bill (no proration). A shop that may not add (past due…) is only
 * lowered, as always. Each shop's change is its own audit row
 * (`website_addon_sync`, reason `move_price`).
 */
export async function moveAddonSubscribers(actorId: string): Promise<ReconcileReport> {
  return syncEverySubscription({ reason: 'move_price', actorId, movePrices: true })
}

async function syncEverySubscription(opts: { reason: string; actorId?: string; movePrices?: boolean }): Promise<ReconcileReport> {
  const tenants = await editableSubscriptionTenants()
  const report: ReconcileReport = { checked: 0, applied: 0, failed: 0, notReady: 0 }
  for (const tenantId of tenants) {
    report.checked++
    const r = await syncShopAddons(tenantId, opts)
    if (r.status === 'applied') {
      report.applied++
      console.warn(`[website-addons] ${opts.reason} changed items`, tenantId, JSON.stringify(r.ops))
    } else if (r.status === 'failed') report.failed++
    else if (r.status === 'not_ready') report.notReady++
  }
  return report
}

// ── Prices → Stripe ─────────────────────────────────────────────────────

/** The Stripe Product's name: "Sol website" or "Sol website style: <name>". */
export function addonProductName(code: string, styleNames: ReadonlyMap<string, string>): string {
  if (code === ADDON_WEBSITE) return 'Sol website'
  if (code === ADDON_CHANNEL) return 'Sol sales channel'
  if (code === ADDON_EXTRA_USER) return 'Sol extra user'
  if (code === ADDON_EXTRA_LOCATION) return 'Sol extra location'
  if (code === ADDON_TWO_WAY) return 'Sol two-way texting'
  if (code === ADDON_VOICE) return 'Sol AI phone answering'
  const slug = code.replace(/^style:/, '')
  return `Sol website style: ${styleNames.get(slug) ?? slug}`
}

async function loadStyleNames(admin: Admin): Promise<Map<string, string>> {
  const { data, error } = await admin.from('storefront_styles').select('slug, name_en')
  if (error) throw new Error(`styles read: ${error.message}`)
  return new Map((data ?? []).map((s) => [s.slug, s.name_en]))
}

type SavedPriceIds = {
  stripe_product_id: string | null
  stripe_price_monthly_id: string | null
  stripe_price_yearly_id: string | null
}

type AddonStripeIds = { productId: string | null; monthlyPriceId: string | null; yearlyPriceId: string | null }

/**
 * The Stripe Product + monthly + yearly Prices of ONE code at `cents` a
 * month. Creates the Product only when there is something to charge. Throws
 * on a Stripe failure (the caller writes nothing then).
 *
 * It never deactivates anything: the new Prices are made (or turned back on)
 * FIRST, and the Prices they replace come back in `retire` — the caller
 * deactivates them only AFTER the database points at the new ones
 * (`retireAddonPrices`). A failure half-way therefore never leaves Sol's row
 * on an inactive Price.
 */
async function stripeAddonPrices(args: {
  code: string
  cents: number
  saved: SavedPriceIds | null
  products: readonly StripeProduct[]
  styleNames: ReadonlyMap<string, string>
}): Promise<AddonStripeIds & { retire: string[] }> {
  const saved = args.saved
  const name = addonProductName(args.code, args.styleNames)
  const metadata = { sol_kind: SOL_KIND_ADDON, sol_addon_code: args.code }

  const existing =
    (saved?.stripe_product_id ? args.products.find((p) => p.id === saved.stripe_product_id) : null) ??
    args.products.find((p) => p.metadata?.sol_addon_code === args.code && p.metadata?.sol_kind === SOL_KIND_ADDON) ??
    null
  if (!existing && args.cents === 0) {
    // Nothing to charge and nothing on Stripe yet: no Product.
    return { productId: null, monthlyPriceId: null, yearlyPriceId: null, retire: [] }
  }
  let product: StripeProduct
  if (!existing) product = await createProduct({ name, metadata })
  else if (existing.name !== name || existing.metadata?.sol_addon_code !== args.code || !existing.active) {
    product = await updateProduct(existing.id, { name, metadata, active: true })
  } else product = existing

  const prices = await listPricesForProduct(product.id)
  const monthly = await ensureAddonPrice({
    product,
    prices,
    code: args.code,
    interval: 'month',
    cents: args.cents,
    saved: saved?.stripe_price_monthly_id ?? null,
  })
  const yearly = await ensureAddonPrice({
    product,
    prices,
    code: args.code,
    interval: 'year',
    cents: centsForInterval(args.cents, 'year'),
    saved: saved?.stripe_price_yearly_id ?? null,
  })
  return {
    productId: product.id,
    monthlyPriceId: monthly.id,
    yearlyPriceId: yearly.id,
    retire: [monthly.retire, yearly.retire].filter((id): id is string => !!id),
  }
}

/**
 * The active Price of one interval at `cents` (found, turned back on, or
 * made) and the saved Price it replaces (`retire`, still active — to
 * deactivate after the save). 0 = no Price; the saved one is retired.
 */
async function ensureAddonPrice(args: {
  product: StripeProduct
  prices: readonly StripePrice[]
  code: string
  interval: AddonInterval
  cents: number
  saved: string | null
}): Promise<{ id: string | null; retire: string | null }> {
  const savedPrice = args.saved ? args.prices.find((p) => p.id === args.saved) : null
  const retireFor = (id: string | null) => (savedPrice?.active && savedPrice.id !== id ? savedPrice.id : null)
  if (args.cents === 0) return { id: null, retire: retireFor(null) }
  const same = (p: StripePrice) =>
    p.recurring?.interval === args.interval &&
    p.recurring.interval_count === 1 &&
    p.unit_amount === args.cents &&
    p.currency === 'usd' &&
    p.metadata?.sol_kind === SOL_KIND_ADDON &&
    p.metadata?.sol_addon_code === args.code
  const match = args.prices.find((p) => p.active && same(p))
  if (match) return { id: match.id, retire: retireFor(match.id) }
  // Back to an amount Sol charged before: the same Price is turned on again
  // (never a second Price for the same amount, never a replayed create).
  const earlier = args.prices.find((p) => !p.active && same(p))
  if (earlier) {
    const on = await activatePrice(earlier.id)
    return { id: on.id, retire: retireFor(on.id) }
  }
  const created = await createRecurringPrice({
    productId: args.product.id,
    unitAmountCents: args.cents,
    interval: args.interval,
    metadata: {
      sol_kind: SOL_KIND_ADDON,
      sol_addon_code: args.code,
      cycle: args.interval === 'year' ? 'yearly' : 'monthly',
    },
    replacesPriceId: args.saved,
  })
  return { id: created.id, retire: retireFor(created.id) }
}

/**
 * Deactivate the Prices a saved change replaced — called only after the
 * database points at the new active ones. A failure is logged, never fatal:
 * an old Price left active only means it can still be chosen on Stripe's
 * dashboard; Sol never bills a new item on it. Answers the ids it could not
 * deactivate.
 */
async function retireAddonPrices(code: string, ids: readonly string[]): Promise<string[]> {
  const failed: string[] = []
  for (const id of ids) {
    try {
      await deactivatePrice(id)
    } catch (e) {
      console.error('[website-addons] old price not deactivated', code, id, e instanceof Error ? e.message : e)
      failed.push(id)
    }
  }
  return failed
}

// ── Admin > Websites billing: one price ─────────────────────────────────

export type SaveAddonPriceResult =
  | { ok: true; changed: boolean; cents: number }
  | {
      ok: false
      error: 'stripe_not_set_up' | 'amount_invalid' | 'amount_fraction' | 'unknown_code' | 'read_failed' | 'stripe_failed' | 'save_failed'
    }

/**
 * Sol's own (platform) Stripe key is set. Every admin add-on action that
 * calls Stripe checks this FIRST and answers `stripe_not_set_up` before
 * touching anything (rule 17: the platform key was removed 2026-11-21 and is
 * set again only with Sol's own Stripe account).
 */
export function platformStripeReady(): boolean {
  return !!process.env.STRIPE_SECRET_KEY?.trim()
}

/** The add-on codes that are not a style (the CHECK in patches/0302 lists the same). */
// Change with the CHECK billing_addon_prices_code_check (patches/0317).
const FIXED_ADDON_CODES: ReadonlySet<string> = new Set([ADDON_WEBSITE, ADDON_CHANNEL, ADDON_EXTRA_USER, ADDON_EXTRA_LOCATION, ADDON_TWO_WAY, ADDON_VOICE])

/** `website`, `channel`, `extra_user`, `extra_location` or `style:<slug>` of a style the catalog holds (removed ones included: their sites are still billed). */
export function isAddonCode(code: string): boolean {
  return FIXED_ADDON_CODES.has(code) || /^style:[a-z0-9-]{1,40}$/.test(code)
}

/**
 * Save ONE add-on price (Admin > Websites billing; requireSuperAdmin FIRST).
 * Stripe first, then the database: the Product / Prices for the new amount
 * are made (or an earlier Price turned back on; none for 0), and only when
 * Stripe answered are the amount and the ids written together — a Stripe
 * failure leaves Sol's price as it was. The Prices replaced are deactivated
 * LAST, after the save (a failure there is logged and audited, not fatal).
 * Setting 0 removes the item from subscribers at the next nightly reconcile
 * (no Move needed). Shops already on the old Price keep it
 * until "Move subscribers to the new price". Audited (`website_addon_price`:
 * cents before / after, Stripe ids before / after).
 */
export async function saveAddonPrice(args: { code: string; amountText: string; actorId: string }): Promise<SaveAddonPriceResult> {
  if (!platformStripeReady()) return { ok: false, error: 'stripe_not_set_up' }
  const parsed = parseAdminAmount(args.amountText)
  if (!parsed.ok) return { ok: false, error: parsed.error }
  if (!isAddonCode(args.code)) return { ok: false, error: 'unknown_code' }

  const admin = createAdminClient()
  let row: (SavedPriceIds & { amount_monthly: number | string }) | null
  let styleNames: Map<string, string>
  try {
    const [r, names] = await Promise.all([
      admin
        .from('billing_addon_prices')
        .select('amount_monthly, stripe_product_id, stripe_price_monthly_id, stripe_price_yearly_id')
        .eq('code', args.code)
        .maybeSingle(),
      loadStyleNames(admin),
    ])
    if (r.error) throw new Error(r.error.message)
    row = r.data
    styleNames = names
  } catch (e) {
    console.error('[website-addons] price read', args.code, e instanceof Error ? e.message : e)
    return { ok: false, error: 'read_failed' }
  }
  if (!FIXED_ADDON_CODES.has(args.code) && !styleNames.has(args.code.slice('style:'.length))) {
    return { ok: false, error: 'unknown_code' }
  }

  const before = row ? amountToCents(row.amount_monthly) : null
  const onStripe = parsed.cents === 0 || (!!row?.stripe_price_monthly_id && !!row?.stripe_price_yearly_id)
  if (row && before === parsed.cents && onStripe) return { ok: true, changed: false, cents: parsed.cents }

  let ids: AddonStripeIds & { retire: string[] }
  try {
    ids = await stripeAddonPrices({
      code: args.code,
      cents: parsed.cents,
      saved: row,
      products: await listAllProducts(),
      styleNames,
    })
  } catch (e) {
    console.error('[website-addons] price → Stripe', args.code, e instanceof Error ? e.message : e)
    return { ok: false, error: 'stripe_failed' }
  }

  const { error } = await admin.from('billing_addon_prices').upsert(
    {
      code: args.code,
      // A whole-cents decimal below $10M: its JSON form is exactly the text
      // ("12.34"), so numeric(18,4) receives no float error.
      amount_monthly: Number(centsToAmount(parsed.cents)),
      stripe_product_id: ids.productId,
      stripe_price_monthly_id: ids.monthlyPriceId,
      stripe_price_yearly_id: ids.yearlyPriceId,
      updated_by: args.actorId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'code' },
  )
  const changes = {
    code: args.code,
    from_cents: before,
    to_cents: parsed.cents,
    stripe_before: row
      ? { product: row.stripe_product_id, monthly: row.stripe_price_monthly_id, yearly: row.stripe_price_yearly_id }
      : null,
    stripe_after: { product: ids.productId, monthly: ids.monthlyPriceId, yearly: ids.yearlyPriceId },
  }
  if (error) {
    // Stripe changed and Sol did not: say so in the audit; saving again repairs it.
    console.error('[website-addons] price write', args.code, error.message)
    await logPlatformAudit({ userId: args.actorId, action: 'website_addon_price', tableName: 'billing_addon_prices', changes: { ...changes, saved: false, error: error.message.slice(0, 300) } })
    return { ok: false, error: 'save_failed' }
  }
  // Sol now points at the new Prices: only now are the old ones turned off.
  const notRetired = await retireAddonPrices(args.code, ids.retire)
  await logPlatformAudit({
    userId: args.actorId,
    action: 'website_addon_price',
    tableName: 'billing_addon_prices',
    changes: { ...changes, saved: true, retired: ids.retire.filter((id) => !notRetired.includes(id)), ...(notRetired.length ? { not_retired: notRetired } : {}) },
  })
  return { ok: true, changed: true, cents: parsed.cents }
}
