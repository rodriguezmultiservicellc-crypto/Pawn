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
 */

import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import {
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
import { amountToCents, centsForInterval } from './addon-money'
import {
  ADDON_WEBSITE,
  addonEligibility,
  addonItemsOf,
  AddonNotReadyError,
  AddonPriceError,
  decideChange,
  itemChanges,
  itemChangesBody,
  shrinkOps,
  SOL_KIND_ADDON,
  subscriptionEditable,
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
}

/** Everything billing needs about a shop. A failed read throws (rule 53). */
export async function loadAddonState(tenantId: string, admin: Admin = createAdminClient()): Promise<AddonBillingState> {
  const [tenant, sub, prices, sites] = await Promise.all([
    admin.from('tenants').select('website_billing_comp').eq('id', tenantId).maybeSingle(),
    admin
      .from('tenant_subscriptions')
      .select('status, stripe_subscription_id, billing_cycle')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    admin.from('billing_addon_prices').select('code, amount_monthly, stripe_price_monthly_id, stripe_price_yearly_id'),
    admin.from('storefront_sites').select('style').eq('tenant_id', tenantId).is('deleted_at', null),
  ])
  const failed = tenant.error ?? sub.error ?? prices.error ?? sites.error
  if (failed) throw new Error(`addon state: ${failed.message}`)
  if (!tenant.data) throw new Error('addon state: tenant not found')
  const comp = !!tenant.data.website_billing_comp
  const subscription: SubscriptionState = sub.data
    ? { status: sub.data.status, stripeSubscriptionId: sub.data.stripe_subscription_id }
    : null
  return {
    comp,
    subscription,
    interval: sub.data?.billing_cycle === 'yearly' ? 'year' : 'month',
    eligibility: addonEligibility(subscription, comp),
    prices: prices.data ?? [],
    sites: (sites.data ?? []).map((s) => ({ style: s.style })),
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
  opts: { sites?: readonly BillableSite[]; actorId?: string | null; reason: string },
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
    wanted = wantedAddonItems({ sites: opts.sites ?? state.sites, prices: state.prices, interval, comp: state.comp })
    ops = state.eligibility.kind === 'refused' ? shrinkOps(wanted, current) : itemChanges(wanted, current, interval)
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
  actorId: string
  reason: string
  next: (current: readonly BillableSite[]) => BillableSite[]
  write: () => Promise<R>
}): Promise<R | { ok: false; error: BillingRefusal }> {
  const state = await loadAddonState(args.tenantId)
  const nextSites = args.next(state.sites)
  let decision: ReturnType<typeof decideChange>
  try {
    const before = wantedAddonItems({ sites: state.sites, prices: state.prices, interval: state.interval, comp: state.comp })
    const after = wantedAddonItems({ sites: nextSites, prices: state.prices, interval: state.interval, comp: state.comp })
    decision = decideChange({ before, after, eligibility: state.eligibility })
  } catch (e) {
    // A price Sol cannot bill safely (part of a cent): refuse anything that would bill it.
    console.error('[website-addons] decide', args.tenantId, e instanceof Error ? e.message : e)
    return { ok: false, error: 'addon_not_ready' }
  }
  if (!decision.ok) return { ok: false, error: decision.error }

  if (decision.order === 'stripe_first') {
    const pre = await syncShopAddons(args.tenantId, { sites: nextSites, actorId: args.actorId, reason: `${args.reason}:before` })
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
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenant_subscriptions')
    .select('tenant_id, status, stripe_subscription_id')
  if (error) throw new Error(`reconcile read: ${error.message}`)
  const tenants = [
    ...new Set(
      (data ?? [])
        .filter((s) => subscriptionEditable({ status: s.status, stripeSubscriptionId: s.stripe_subscription_id }))
        .map((s) => s.tenant_id),
    ),
  ].sort()
  const report: ReconcileReport = { checked: 0, applied: 0, failed: 0, notReady: 0 }
  for (const tenantId of tenants) {
    report.checked++
    const r = await syncShopAddons(tenantId, { reason: 'reconcile' })
    if (r.status === 'applied') {
      report.applied++
      console.warn('[website-addons] reconcile fixed drift', tenantId, JSON.stringify(r.ops))
    } else if (r.status === 'failed') report.failed++
    else if (r.status === 'not_ready') report.notReady++
  }
  return report
}

// ── Prices → Stripe ─────────────────────────────────────────────────────

export type AddonPriceSyncReport = Array<{
  code: string
  productId: string | null
  monthlyPriceId: string | null
  yearlyPriceId: string | null
}>

/** The Stripe Product's name: "Sol website" or "Sol website style: <name>". */
export function addonProductName(code: string, styleNames: ReadonlyMap<string, string>): string {
  if (code === ADDON_WEBSITE) return 'Sol website'
  const slug = code.replace(/^style:/, '')
  return `Sol website style: ${styleNames.get(slug) ?? slug}`
}

/**
 * Mirror billing_addon_prices into Stripe, like `syncStripePlans` does for
 * plans: one Product per code (metadata sol_kind 'addon' + sol_addon_code), a
 * monthly Price at the amount and a yearly Price at 12 × (plan answer 3),
 * both marked `sol_kind: 'addon'` so `planItemOf` never takes them for the
 * plan. A changed amount = a NEW Price (Stripe never edits one); the old one
 * is deactivated — subscriptions already on it keep paying it until Sol's
 * admin moves them. Amount 0 = no Price. Writes the ids back. Safe to repeat.
 */
export async function syncAddonPrices(): Promise<AddonPriceSyncReport> {
  const admin = createAdminClient()
  const [{ data: rows, error }, { data: styles, error: sErr }] = await Promise.all([
    admin
      .from('billing_addon_prices')
      .select('code, amount_monthly, stripe_product_id, stripe_price_monthly_id, stripe_price_yearly_id')
      .order('code'),
    admin.from('storefront_styles').select('slug, name_en'),
  ])
  if (error || sErr) throw new Error(`addon prices read: ${(error ?? sErr)?.message}`)
  if (!rows?.length) return []
  const styleNames = new Map((styles ?? []).map((s) => [s.slug, s.name_en]))

  const products = await listAllProducts()
  const out: AddonPriceSyncReport = []
  for (const row of rows) {
    const cents = amountToCents(row.amount_monthly)
    if (cents === null) throw new Error(`addon_price_invalid:${row.code}`)
    const name = addonProductName(row.code, styleNames)
    const metadata = { sol_kind: SOL_KIND_ADDON, sol_addon_code: row.code }

    const existing =
      (row.stripe_product_id ? products.find((p) => p.id === row.stripe_product_id) : null) ??
      products.find((p) => p.metadata?.sol_addon_code === row.code && p.metadata?.sol_kind === SOL_KIND_ADDON) ??
      null
    let product: StripeProduct
    if (!existing) product = await createProduct({ name, metadata })
    else if (existing.name !== name || existing.metadata?.sol_addon_code !== row.code || !existing.active) {
      product = await updateProduct(existing.id, { name, metadata, active: true })
    } else product = existing

    const prices = await listPricesForProduct(product.id)
    const monthly = await ensureAddonPrice({ product, prices, code: row.code, interval: 'month', cents, saved: row.stripe_price_monthly_id })
    const yearly = await ensureAddonPrice({
      product,
      prices,
      code: row.code,
      interval: 'year',
      cents: centsForInterval(cents, 'year'),
      saved: row.stripe_price_yearly_id,
    })

    if (product.id !== row.stripe_product_id || monthly !== row.stripe_price_monthly_id || yearly !== row.stripe_price_yearly_id) {
      const { error: upErr } = await admin
        .from('billing_addon_prices')
        .update({ stripe_product_id: product.id, stripe_price_monthly_id: monthly, stripe_price_yearly_id: yearly })
        .eq('code', row.code)
      if (upErr) throw new Error(`addon prices write (${row.code}): ${upErr.message}`)
    }
    out.push({ code: row.code, productId: product.id, monthlyPriceId: monthly, yearlyPriceId: yearly })
  }
  return out
}

async function ensureAddonPrice(args: {
  product: StripeProduct
  prices: readonly StripePrice[]
  code: string
  interval: AddonInterval
  cents: number
  saved: string | null
}): Promise<string | null> {
  const savedPrice = args.saved ? args.prices.find((p) => p.id === args.saved) : null
  if (args.cents === 0) {
    if (savedPrice?.active) await deactivatePrice(savedPrice.id)
    return null
  }
  const match = args.prices.find(
    (p) =>
      p.active &&
      p.recurring?.interval === args.interval &&
      p.recurring.interval_count === 1 &&
      p.unit_amount === args.cents &&
      p.currency === 'usd' &&
      p.metadata?.sol_kind === SOL_KIND_ADDON &&
      p.metadata?.sol_addon_code === args.code,
  )
  if (match) return match.id
  if (savedPrice?.active) await deactivatePrice(savedPrice.id)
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
  return created.id
}
