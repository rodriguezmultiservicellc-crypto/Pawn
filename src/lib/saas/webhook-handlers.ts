import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { sendDunningEmail } from './dunning'
import { sendNewTenantSignupNotification } from './admin-notify'
import { PlanItemError, planItemOf, productIdOf } from './plan-item'
import { syncShopAddons } from './addons-server'
import { isPromoPriceId } from './promo'
import type { Database } from '@/types/database'

type SubscriptionStatus = Database['public']['Enums']['subscription_status']
type BillingCycle = Database['public']['Enums']['billing_cycle']

// ── Minimal Stripe response shapes ──────────────────────────────────────
//
// We type only the fields we read so the rest of the payload doesn't need
// declaring. Anything not listed here is intentionally unused.

export type StripeSubscriptionItem = {
  id: string
  price: {
    id: string
    product: string | { id: string } | null
    metadata?: Record<string, string> | null
    recurring: { interval: 'day' | 'week' | 'month' | 'year' } | null
  }
}

export type StripeSubscription = {
  id: string
  customer: string
  status: string
  metadata: Record<string, string>
  items: { data: StripeSubscriptionItem[] }
  current_period_start: number | null
  current_period_end: number | null
  /** When the subscription started (Stripe sends it on every subscription). */
  start_date?: number | null
  trial_end: number | null
  cancel_at_period_end: boolean
  canceled_at: number | null
  cancellation_details?: {
    reason?: string | null
    comment?: string | null
  } | null
}

export type StripeInvoice = {
  id: string
  customer: string
  subscription: string | null
  status: string
  amount_due: number
  amount_paid: number
  total: number
  currency: string
  period_start: number | null
  period_end: number | null
  due_date: number | null
  status_transitions?: { paid_at: number | null } | null
  hosted_invoice_url: string | null
  invoice_pdf: string | null
  billing_reason: string | null
}

export type StripeEvent = {
  id: string
  type: string
  created: number
  data: { object: unknown }
}

// ── Mapping helpers ─────────────────────────────────────────────────────

/** Stripe spells it 'canceled'; our enum stores 'cancelled'. Map anything
 *  unknown (e.g. 'paused') to a safe-but-loud bucket so we surface it via
 *  audit but don't crash. */
function mapStatus(stripeStatus: string): SubscriptionStatus {
  switch (stripeStatus) {
    case 'trialing':
    case 'active':
    case 'past_due':
    case 'unpaid':
    case 'incomplete':
    case 'incomplete_expired':
      return stripeStatus
    case 'canceled':
      return 'cancelled'
    case 'paused':
      // Stripe pauses subscriptions when the operator opts in — treat like
      // past_due so feature gates still degrade. Audit log captures the
      // raw Stripe value.
      return 'past_due'
    default:
      return 'incomplete'
  }
}

function isoFromUnix(unix: number | null | undefined): string | null {
  if (unix == null || !Number.isFinite(unix)) return null
  return new Date(unix * 1000).toISOString()
}

/** The cycle is the PLAN item's price interval (planItemOf — never the
 *  subscription's first item, which may be an add-on). */
function cycleFromPlanItem(item: StripeSubscriptionItem): BillingCycle {
  return item.price?.recurring?.interval === 'year' ? 'yearly' : 'monthly'
}

// ── Tenant resolution ───────────────────────────────────────────────────

/**
 * Find our tenant_id for a Stripe event. Prefer metadata.tenant_id (we
 * stamp it on every checkout we initiate). Fall back to looking up
 * tenant_subscriptions.stripe_customer_id — covers the case where a
 * subscription was created outside our flow (e.g. test mode, support).
 *
 * Returns null when no match — webhook handler logs and returns 200 so
 * Stripe doesn't retry forever.
 */
async function resolveTenantId(args: {
  metadataTenantId?: string | null
  stripeCustomerId: string
}): Promise<string | null> {
  if (args.metadataTenantId) return args.metadataTenantId
  const admin = createAdminClient()
  const { data } = await admin
    .from('tenant_subscriptions')
    .select('tenant_id')
    .eq('stripe_customer_id', args.stripeCustomerId)
    .maybeSingle()
  return data?.tenant_id ?? null
}

/** The plan of a Stripe product, with its promo price ids (patches/0286, 0289). */
async function resolvePlan(stripeProductId: string): Promise<{
  id: string
  stripe_promo_price_monthly_id: string | null
  stripe_promo_price_yearly_id: string | null
} | null> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('subscription_plans')
    .select('id, stripe_promo_price_monthly_id, stripe_promo_price_yearly_id')
    .eq('stripe_product_id', stripeProductId)
    .maybeSingle()
  return data ?? null
}

// ── Handlers ────────────────────────────────────────────────────────────

/**
 * Websites add-on (patches/0257): a Sol subscription that ENDS suspends the
 * shop's live websites (`billing_suspended_at`; the Storefront API then answers
 * `site_suspended`) — unless the shop is complimentary. Stripe only ends a
 * subscription after its own retries of a failed payment (the dunning), so
 * this comes after the same grace the rest of Sol gives. The add-on items went
 * with the subscription: the mirror goes to 0. Throws on a failed write so the
 * route answers 500 and Stripe sends the event again.
 */
export async function suspendWebsitesForBilling(tenantId: string, subscriptionId: string): Promise<number> {
  const admin = createAdminClient()
  const { data: tenant, error: tErr } = await admin
    .from('tenants')
    .select('website_billing_comp')
    .eq('id', tenantId)
    .maybeSingle()
  if (tErr) throw new Error(`website_suspend_read: ${tErr.message}`)
  const { error: mErr } = await admin
    .from('tenant_addon_items')
    .update({ quantity: 0, stripe_subscription_item_id: null, stripe_price_id: null, synced_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
  if (mErr) throw new Error(`website_addon_mirror: ${mErr.message}`)
  if (tenant?.website_billing_comp) return 0
  const { data, error } = await admin
    .from('storefront_sites')
    .update({ billing_suspended_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .is('billing_suspended_at', null)
    .select('id')
  if (error) throw new Error(`website_suspend: ${error.message}`)
  const ids = (data ?? []).map((r) => r.id)
  if (ids.length) {
    await logAudit({
      tenantId,
      userId: null,
      action: 'website_billing_suspend',
      tableName: 'storefront_sites',
      recordId: tenantId,
      changes: { suspended: true, site_ids: ids, stripe_subscription_id: subscriptionId },
    })
  }
  return ids.length
}

/** A subscription that is active or trialing again lifts the suspension (and a new one gets its add-on items). */
async function liftWebsiteSuspension(tenantId: string, subscriptionId: string): Promise<void> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .update({ billing_suspended_at: null })
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .not('billing_suspended_at', 'is', null)
    .select('id')
  if (error) throw new Error(`website_unsuspend: ${error.message}`)
  if (data?.length) {
    await logAudit({
      tenantId,
      userId: null,
      action: 'website_billing_suspend',
      tableName: 'storefront_sites',
      recordId: tenantId,
      changes: { suspended: false, site_ids: data.map((r) => r.id), stripe_subscription_id: subscriptionId },
    })
  }
}

export async function handleSubscriptionUpsert(
  sub: StripeSubscription,
  opts: { created?: boolean } = {},
): Promise<{ ok: boolean; tenantId: string | null; reason?: string }> {
  const tenantId = await resolveTenantId({
    metadataTenantId: sub.metadata?.tenant_id ?? null,
    stripeCustomerId: sub.customer,
  })
  if (!tenantId) return { ok: false, tenantId: null, reason: 'no_tenant' }

  const admin = createAdminClient()

  // The plan item, told from add-on items (website, styles) by its price's
  // sol_kind marker, else by being on one of Sol's plan products.
  const { data: planProducts, error: productsErr } = await admin
    .from('subscription_plans')
    .select('stripe_product_id')
  if (productsErr) {
    // Thrown so the route answers 500 and Stripe retries.
    throw new Error(`plan_products_read: ${productsErr.message}`)
  }
  let planItem: StripeSubscriptionItem
  try {
    planItem = planItemOf(sub, (planProducts ?? []).map((p) => p.stripe_product_id))
  } catch (e) {
    if (e instanceof PlanItemError) {
      return { ok: false, tenantId, reason: `${e.code}:${e.itemIds.join(',')}` }
    }
    throw e
  }

  const productId = productIdOf(planItem)
  const planRow = productId ? await resolvePlan(productId) : null
  if (!planRow) {
    return { ok: false, tenantId, reason: `unknown_plan_for_product:${productId}` }
  }
  const planId = planRow.id
  const promoPrice = isPromoPriceId(planRow, planItem.price?.id)

  // "Is this a brand-new tenant subscribing for the first time?" — used
  // below to fire the platform admin-notification email exactly once
  // per tenant. We treat "no prior tenant_subscriptions row OR prior
  // row never had a stripe_subscription_id" as "new". Plan changes,
  // status flips, and trial-end events all come through this same
  // upsert path; we want the email only on first signup.
  const { data: prior } = await admin
    .from('tenant_subscriptions')
    .select('tenant_id, stripe_subscription_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const isNewSignup = !prior || !prior.stripe_subscription_id

  const status = mapStatus(sub.status)
  const billingCycle = cycleFromPlanItem(planItem)

  const { error } = await admin
    .from('tenant_subscriptions')
    .upsert(
      {
        tenant_id: tenantId,
        plan_id: planId,
        status,
        billing_cycle: billingCycle,
        // On a promo price (patches/0286, 0289): the revenue numbers read it.
        promo_price: promoPrice,
        stripe_customer_id: sub.customer,
        stripe_subscription_id: sub.id,
        trial_ends_at: isoFromUnix(sub.trial_end),
        current_period_start: isoFromUnix(sub.current_period_start),
        current_period_end: isoFromUnix(sub.current_period_end),
        cancel_at_period_end: sub.cancel_at_period_end ?? false,
        cancelled_at: isoFromUnix(sub.canceled_at),
        cancel_reason: sub.cancellation_details?.reason ?? null,
      },
      { onConflict: 'tenant_id' },
    )

  if (error) {
    return { ok: false, tenantId, reason: `db_upsert: ${error.message}` }
  }

  // The promo's months start the day the subscription first lands on a promo
  // price (patches/0289; once — a later event changes nothing). A failed
  // write throws → 500 → Stripe retries.
  if (promoPrice) {
    const startedAt = isoFromUnix(sub.start_date ?? null) ?? new Date().toISOString()
    const { error: startErr } = await admin.rpc('tenant_promo_start', { p_tenant: tenantId, p_at: startedAt })
    if (startErr) throw new Error(`promo_start: ${startErr.message}`)
  }

  await logAudit({
    tenantId,
    userId: null,
    action: 'tenant_plan_change',
    tableName: 'tenant_subscriptions',
    recordId: tenantId,
    changes: {
      flow: 'webhook_subscription_upsert',
      stripe_event_status: sub.status,
      mapped_status: status,
      cycle: billingCycle,
      plan_id: planId,
      stripe_subscription_id: sub.id,
      is_new_signup: isNewSignup,
    },
  })

  // Websites add-on: a live subscription lifts a billing suspension. A NEW
  // subscription (the shop subscribed again) gets its websites' add-on items
  // now — only on 'created': on an 'updated' event a site change may be in
  // flight (Stripe first, then the site), and syncing from the database here
  // could remove the item it just added. The nightly reconcile covers the rest.
  if (status === 'active' || status === 'trialing') {
    await liftWebsiteSuspension(tenantId, sub.id)
    if (opts.created) {
      const r = await syncShopAddons(tenantId, { reason: 'subscription_created' })
      if (r.status === 'failed' || r.status === 'not_ready') {
        console.error('[saas-webhook] website add-ons on new subscription', tenantId, r.status)
      }
    }
  }

  // Platform notification — best-effort, fire-and-forget. Never blocks
  // the webhook ack on email send results. Only fires on first signup.
  if (isNewSignup) {
    void notifyAdminsOfNewSignup(tenantId, sub, planId, billingCycle, promoPrice).catch(
      (err) => {
        console.error('[saas-webhook] new_tenant_notify_failed', err)
      },
    )
  }

  return { ok: true, tenantId }
}

async function notifyAdminsOfNewSignup(
  tenantId: string,
  sub: StripeSubscription,
  planId: string,
  billingCycle: BillingCycle,
  promoPrice: boolean,
): Promise<void> {
  const admin = createAdminClient()

  const [tenantRes, planRes] = await Promise.all([
    admin
      .from('tenants')
      .select('name, dba')
      .eq('id', tenantId)
      .maybeSingle(),
    admin
      .from('subscription_plans')
      .select('code, name, price_monthly_cents, price_yearly_cents, promo_price_monthly_cents, promo_price_yearly_cents')
      .eq('id', planId)
      .maybeSingle(),
  ])

  const tenantName =
    tenantRes.data?.dba || tenantRes.data?.name || 'unnamed tenant'
  const planCode = planRes.data?.code ?? 'unknown'
  const planName = planRes.data?.name ?? planCode
  const p = planRes.data
  const amountCents = !p
    ? null
    : billingCycle === 'yearly'
      ? (promoPrice ? p.promo_price_yearly_cents : null) ?? p.price_yearly_cents ?? null
      : (promoPrice ? p.promo_price_monthly_cents : null) ?? p.price_monthly_cents

  await sendNewTenantSignupNotification({
    tenantId,
    tenantName,
    planCode,
    planName,
    cycle: billingCycle,
    amountCents,
    status: sub.status,
  })
}

export async function handleSubscriptionDeleted(
  sub: StripeSubscription,
): Promise<{ ok: boolean; tenantId: string | null; reason?: string }> {
  const tenantId = await resolveTenantId({
    metadataTenantId: sub.metadata?.tenant_id ?? null,
    stripeCustomerId: sub.customer,
  })
  if (!tenantId) return { ok: false, tenantId: null, reason: 'no_tenant' }

  const admin = createAdminClient()

  // Only the shop's CURRENT subscription ending means anything: an old or
  // replaced one (a plan change made a new subscription, a test one…) ending
  // must not cancel the row, zero the add-on mirror or suspend the websites.
  // No stored id = today's behavior (nothing to compare with).
  const { data: stored, error: readErr } = await admin
    .from('tenant_subscriptions')
    .select('stripe_subscription_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (readErr) throw new Error(`subscription_read: ${readErr.message}`)
  if (stored?.stripe_subscription_id && stored.stripe_subscription_id !== sub.id) {
    console.warn('[saas-webhook] subscription_deleted for a subscription that is not the stored one; ignored', tenantId, sub.id)
    return { ok: true, tenantId, reason: 'not_current_subscription' }
  }

  const cancelledAtIso =
    isoFromUnix(sub.canceled_at) ?? new Date().toISOString()

  const { error } = await admin
    .from('tenant_subscriptions')
    .update({
      status: 'cancelled',
      cancelled_at: cancelledAtIso,
      cancel_at_period_end: false,
      cancel_reason: sub.cancellation_details?.reason ?? null,
    })
    .eq('tenant_id', tenantId)

  if (error) return { ok: false, tenantId, reason: `db_update: ${error.message}` }

  // Websites go off with the subscription (comp shops excepted). A failed
  // write throws → 500 → Stripe retries the event.
  await suspendWebsitesForBilling(tenantId, sub.id)

  // The promo price is kept for life WHILE SUBSCRIBED (patches/0288-0289,
  // Eddy): the subscription ending ends it, and frees the store's place in
  // its state's limit. A failed write throws → 500 → Stripe retries.
  const { error: promoErr } = await admin.rpc('tenant_promo_price_set', {
    p_tenant: tenantId,
    p_on: false,
    // The system (the generated types do not know the argument takes NULL).
    p_actor: null as unknown as string,
    p_reason: 'subscription_ended',
  })
  if (promoErr) throw new Error(`promo_off: ${promoErr.message}`)

  await logAudit({
    tenantId,
    userId: null,
    action: 'tenant_plan_change',
    tableName: 'tenant_subscriptions',
    recordId: tenantId,
    changes: {
      flow: 'webhook_subscription_deleted',
      stripe_subscription_id: sub.id,
      cancelled_at: cancelledAtIso,
    },
  })

  void sendDunningEmail({
    tenantId,
    kind: 'saas_subscription_cancelled',
    vars: {},
  }).catch((err) => {
    console.error('[saas-webhook] dunning_cancelled_failed', err)
  })

  return { ok: true, tenantId }
}

export async function handleInvoicePaid(
  invoice: StripeInvoice,
): Promise<{ ok: boolean; tenantId: string | null; reason?: string }> {
  if (!invoice.subscription) {
    return { ok: false, tenantId: null, reason: 'no_subscription_on_invoice' }
  }

  const tenantId = await resolveTenantId({
    metadataTenantId: null,
    stripeCustomerId: invoice.customer,
  })
  if (!tenantId) return { ok: false, tenantId: null, reason: 'no_tenant' }

  const admin = createAdminClient()
  const paidAtIso =
    isoFromUnix(invoice.status_transitions?.paid_at ?? null) ??
    new Date().toISOString()

  // Capture the subscription's pre-update status so we can detect recovery
  // (past_due / unpaid -> active) AFTER the subscription.updated event
  // sets it back to active. We fire the recovery email here on invoice
  // paid since that's the actionable signal (money landed).
  const { data: preStatus } = await admin
    .from('tenant_subscriptions')
    .select('status')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const wasFailing =
    preStatus?.status === 'past_due' || preStatus?.status === 'unpaid'

  // Cache row in billing_invoices.
  const { error: invErr } = await admin.from('billing_invoices').upsert(
    {
      tenant_id: tenantId,
      stripe_invoice_id: invoice.id,
      amount_cents: invoice.total,
      currency: (invoice.currency ?? 'usd').toLowerCase(),
      status: invoice.status,
      period_start: isoFromUnix(invoice.period_start),
      period_end: isoFromUnix(invoice.period_end),
      due_date: isoFromUnix(invoice.due_date),
      paid_at: paidAtIso,
      hosted_invoice_url: invoice.hosted_invoice_url,
      invoice_pdf_url: invoice.invoice_pdf,
    },
    { onConflict: 'stripe_invoice_id' },
  )
  if (invErr) {
    return { ok: false, tenantId, reason: `invoices_upsert: ${invErr.message}` }
  }

  // Snapshot onto the parent subscription row for fast UI rendering.
  const { error: subErr } = await admin
    .from('tenant_subscriptions')
    .update({
      last_invoice_id: invoice.id,
      last_invoice_amount_cents: invoice.total,
      last_invoice_paid_at: paidAtIso,
    })
    .eq('tenant_id', tenantId)
  if (subErr) {
    return { ok: false, tenantId, reason: `sub_snapshot: ${subErr.message}` }
  }

  await logAudit({
    tenantId,
    userId: null,
    action: 'tenant_plan_change',
    tableName: 'billing_invoices',
    recordId: invoice.id,
    changes: {
      flow: 'webhook_invoice_paid',
      amount_cents: invoice.total,
      currency: invoice.currency,
      was_failing: wasFailing,
    },
  })

  if (wasFailing) {
    // Best-effort recovery email — never blocks webhook ack on send result.
    void sendDunningEmail({
      tenantId,
      kind: 'saas_payment_recovered',
      vars: { amount_cents: invoice.total },
    }).catch((err) => {
      console.error('[saas-webhook] dunning_recovered_failed', err)
    })
  }

  return { ok: true, tenantId }
}

export async function handleInvoicePaymentFailed(
  invoice: StripeInvoice,
): Promise<{ ok: boolean; tenantId: string | null; reason?: string }> {
  const tenantId = await resolveTenantId({
    metadataTenantId: null,
    stripeCustomerId: invoice.customer,
  })
  if (!tenantId) return { ok: false, tenantId: null, reason: 'no_tenant' }

  const admin = createAdminClient()

  const { error } = await admin.from('billing_invoices').upsert(
    {
      tenant_id: tenantId,
      stripe_invoice_id: invoice.id,
      amount_cents: invoice.total,
      currency: (invoice.currency ?? 'usd').toLowerCase(),
      status: invoice.status,
      period_start: isoFromUnix(invoice.period_start),
      period_end: isoFromUnix(invoice.period_end),
      due_date: isoFromUnix(invoice.due_date),
      paid_at: null,
      hosted_invoice_url: invoice.hosted_invoice_url,
      invoice_pdf_url: invoice.invoice_pdf,
    },
    { onConflict: 'stripe_invoice_id' },
  )
  if (error) {
    return { ok: false, tenantId, reason: `invoices_upsert: ${error.message}` }
  }

  await logAudit({
    tenantId,
    userId: null,
    action: 'tenant_plan_change',
    tableName: 'billing_invoices',
    recordId: invoice.id,
    changes: {
      flow: 'webhook_invoice_payment_failed',
      amount_cents: invoice.total,
      currency: invoice.currency,
      due_date_unix: invoice.due_date,
    },
  })

  void sendDunningEmail({
    tenantId,
    kind: 'saas_payment_failed',
    vars: { amount_cents: invoice.total },
  }).catch((err) => {
    console.error('[saas-webhook] dunning_payment_failed_failed', err)
  })

  return { ok: true, tenantId }
}

export async function handleTrialWillEnd(
  sub: StripeSubscription,
): Promise<{ ok: boolean; tenantId: string | null }> {
  const tenantId = await resolveTenantId({
    metadataTenantId: sub.metadata?.tenant_id ?? null,
    stripeCustomerId: sub.customer,
  })
  if (!tenantId) return { ok: false, tenantId: null }

  // Compute days remaining from trial_end so the email body can be
  // specific.
  const trialDays = (() => {
    if (!sub.trial_end) return null
    const ms = sub.trial_end * 1000 - Date.now()
    if (ms <= 0) return 0
    return Math.max(0, Math.ceil(ms / 86_400_000))
  })()

  await logAudit({
    tenantId,
    userId: null,
    action: 'tenant_plan_change',
    tableName: 'tenant_subscriptions',
    recordId: tenantId,
    changes: {
      flow: 'webhook_trial_will_end',
      trial_end: isoFromUnix(sub.trial_end),
      trial_days_remaining: trialDays,
      stripe_subscription_id: sub.id,
    },
  })

  void sendDunningEmail({
    tenantId,
    kind: 'saas_trial_ending',
    vars: trialDays != null ? { trial_days: trialDays } : {},
  }).catch((err) => {
    console.error('[saas-webhook] dunning_trial_ending_failed', err)
  })

  return { ok: true, tenantId }
}
