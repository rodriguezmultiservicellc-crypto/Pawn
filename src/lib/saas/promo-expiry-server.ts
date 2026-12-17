import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { updateSubscriptionPrice } from '@/lib/stripe/saas'
import { platformStripeReady } from './addons-server'
import { missingReviews, planPrice, promoReminderDue, promoState, type PromoSettings } from './promo'
import { sendDunningEmail } from './dunning'
import { loadPromoSettings } from './promo-server'
import { syncWebsiteReview, websiteReviewLink } from './website-review-server'

export type PromoExpiryResult = {
  checked: number
  ended: number
  /** Reminders sent a month before the end (patches/0290). */
  reminded: number
  failed: number
  errors: string[]
}

/**
 * The promo's months are over and the store does not have BOTH reviews
 * (patches/0289): its subscription moves to the plan's LIST price (no
 * proration: the next bill is at list), then the promo is turned off
 * (`tenant_promo_price_set`, reason promo_ended). Stripe first: a store whose
 * price could not be changed keeps the flag and is tried again tomorrow. A
 * store with no Stripe subscription, or one not on a promo price, is only
 * turned off. Also sends the reminder a month before the end (patches/0290).
 * Run daily by /api/cron/promo-expiry.
 */
export async function endExpiredPromos(): Promise<PromoExpiryResult> {
  const admin = createAdminClient()
  const out: PromoExpiryResult = { checked: 0, ended: 0, reminded: 0, failed: 0, errors: [] }
  const settings = await loadPromoSettings(admin)

  const { data: stores, error } = await admin
    .from('tenants')
    .select('id, timezone, promo_price, promo_started_at, promo_review_capterra_at, promo_review_website_at, promo_reminded_at')
    .eq('promo_price', true)
    .not('promo_started_at', 'is', null)
    .is('deleted_at', null)
  if (error) throw new Error(`promo stores: ${error.message}`)

  const now = new Date().toISOString()
  for (const t of stores ?? []) {
    out.checked++
    // The website review (Tocoloro's reviews API): asked BEFORE anything is
    // decided, so a store that reviewed is never reminded or moved to list for
    // it. Recorded by tenant_promo_review_set; not set up / unreachable = as
    // Sol has it (the manual tick still counts).
    if (!t.promo_review_website_at && (await syncWebsiteReview(t.id, admin))) {
      t.promo_review_website_at = now
    }
    const state = promoState(t, settings, todayInTimezone(t.timezone || 'America/New_York'), now)
    if (promoReminderDue(state, t, now) && state.kind === 'running') {
      try {
        if (await remindPromoEnding(t.id, t.timezone || 'America/New_York', state.endsAt, missingReviews(t), settings)) {
          out.reminded++
        }
      } catch (e) {
        out.failed++
        const msg = e instanceof Error ? e.message.slice(0, 160) : 'failed'
        out.errors.push(`${t.id}: reminder: ${msg}`)
        console.error('[promo-expiry] reminder', t.id, msg)
      }
      continue
    }
    if (state.kind !== 'ended') continue
    try {
      const { data: sub, error: subErr } = await admin
        .from('tenant_subscriptions')
        .select('stripe_subscription_id, plan_id, billing_cycle, promo_price')
        .eq('tenant_id', t.id)
        .maybeSingle()
      if (subErr) throw new Error(`subscription: ${subErr.message}`)

      if (sub?.stripe_subscription_id && sub.promo_price) {
        if (!platformStripeReady()) throw new Error('stripe_not_set_up')
        const [{ data: plan, error: planErr }, { data: products, error: prodErr }] = await Promise.all([
          admin.from('subscription_plans').select('*').eq('id', sub.plan_id).maybeSingle(),
          admin.from('subscription_plans').select('stripe_product_id'),
        ])
        if (planErr || prodErr || !plan) throw new Error(`plan: ${planErr?.message ?? prodErr?.message ?? 'not found'}`)
        const cycle = sub.billing_cycle === 'yearly' ? 'yearly' : 'monthly'
        const list = planPrice(plan, cycle, false)
        if (!list.priceId) throw new Error('plan_not_synced_to_stripe')
        await updateSubscriptionPrice({
          subscriptionId: sub.stripe_subscription_id,
          newPriceId: list.priceId,
          planProductIds: (products ?? []).map((p) => p.stripe_product_id),
          prorationBehavior: 'none',
          metadata: { tenant_id: t.id, plan_code: plan.code, cycle },
          // Same subscription, same price, same day: a retry replays, never moves twice.
          idempotencyKey: `pawn_promo_end_${t.id}_${sub.stripe_subscription_id}_${list.priceId}`,
        })
      }

      const { error: offErr } = await admin.rpc('tenant_promo_price_set', {
        p_tenant: t.id,
        p_on: false,
        // The system (the generated types do not know the argument takes NULL).
        p_actor: null as unknown as string,
        p_reason: 'promo_ended',
      })
      if (offErr) throw new Error(`promo off: ${offErr.message}`)
      out.ended++
    } catch (e) {
      out.failed++
      const msg = e instanceof Error ? e.message.slice(0, 160) : 'failed'
      out.errors.push(`${t.id}: ${msg}`)
      console.error('[promo-expiry]', t.id, msg)
    }
  }
  return out
}

/**
 * The reminder email (kind saas_promo_ending) to the store's owners, then
 * `tenant_promo_reminded` — only when at least one email went out, so a
 * store whose emails all failed is tried again the next day. A store with no
 * owner email to write to throws (shows on System health).
 */
async function remindPromoEnding(
  tenantId: string,
  timeZone: string,
  endsAt: string,
  missing: Array<'capterra' | 'website'>,
  settings: PromoSettings,
): Promise<boolean> {
  const day = (locale: string) =>
    new Intl.DateTimeFormat(locale, { timeZone, year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(endsAt))
  // The store's personal review link when the reviews API is set up, else the
  // general link of the promo setting.
  const personal = missing.includes('website') ? await websiteReviewLink(tenantId, 'en') : null
  const results = await sendDunningEmail({
    tenantId,
    kind: 'saas_promo_ending',
    vars: {
      promo_name: settings.name,
      end_date_en: day('en-US'),
      end_date_es: day('es-US'),
      missing: missing.join(','),
      capterra_url: settings.reviewCapterraUrl,
      website_url: personal ?? settings.reviewWebsiteUrl,
    },
  })
  if (results.length === 0) throw new Error('no_owner_email')
  if (!results.some((x) => x.ok)) throw new Error(`not_sent: ${results.map((x) => x.reason ?? 'failed').join(',')}`)
  const admin = createAdminClient()
  const { error } = await admin.rpc('tenant_promo_reminded', { p_tenant: tenantId })
  if (error) throw new Error(`reminded: ${error.message}`)
  return true
}
