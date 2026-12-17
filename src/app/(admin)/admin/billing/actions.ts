'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { setTenantPlan } from '@/lib/saas/subscriptions'
import { syncStripePlans, type SyncReport } from '@/lib/saas/sync'
import { logAudit, logPlatformAudit } from '@/lib/audit'
import { cleanReviewUrl } from '@/lib/saas/promo'
import type { Database } from '@/types/database'

type SubscriptionStatus = Database['public']['Enums']['subscription_status']
type BillingCycle = Database['public']['Enums']['billing_cycle']

const ALLOWED_STATUSES: SubscriptionStatus[] = [
  'trialing',
  'active',
  'past_due',
  'cancelled',
  'unpaid',
  'incomplete',
  'incomplete_expired',
]

const ALLOWED_CYCLES: BillingCycle[] = ['monthly', 'yearly']

export type SetTenantPlanState = {
  error?: string
  ok?: boolean
}

export async function setTenantPlanAction(
  _prev: SetTenantPlanState,
  formData: FormData,
): Promise<SetTenantPlanState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') {
    return { error: 'forbidden' }
  }

  const tenantId = String(formData.get('tenant_id') ?? '').trim()
  const planId = String(formData.get('plan_id') ?? '').trim()
  const status = String(formData.get('status') ?? 'trialing').trim() as SubscriptionStatus
  const billingCycle = String(
    formData.get('billing_cycle') ?? 'monthly',
  ).trim() as BillingCycle
  const trialDaysStr = String(formData.get('trial_days') ?? '').trim()
  const internalNotes = String(formData.get('internal_notes') ?? '').trim()

  if (!tenantId || !planId) return { error: 'tenant_id_and_plan_id_required' }
  if (!ALLOWED_STATUSES.includes(status)) return { error: 'bad_status' }
  if (!ALLOWED_CYCLES.includes(billingCycle)) return { error: 'bad_cycle' }

  let trialEndsAt: string | null = null
  if (status === 'trialing' && trialDaysStr !== '') {
    const days = Number.parseInt(trialDaysStr, 10)
    if (!Number.isFinite(days) || days < 0 || days > 365) {
      return { error: 'bad_trial_days' }
    }
    trialEndsAt = new Date(
      Date.now() + days * 86_400_000,
    ).toISOString()
  }

  try {
    await setTenantPlan({
      tenantId,
      planId,
      status,
      billingCycle,
      trialEndsAt,
      internalNotes: internalNotes || null,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown'
    return { error: msg }
  }

  await logAudit({
    tenantId,
    userId: ctx.userId,
    action: 'tenant_plan_change',
    tableName: 'tenant_subscriptions',
    recordId: tenantId,
    changes: {
      plan_id: planId,
      status,
      billing_cycle: billingCycle,
      trial_ends_at: trialEndsAt,
    },
  })

  revalidatePath('/admin/billing')
  return { ok: true }
}

export type SyncStripePlansState = {
  error?: string
  report?: SyncReport
}

/**
 * Mirror our subscription_plans into Stripe (idempotent fetch-or-create).
 * Returns a per-plan summary so the UI can show what changed. Superadmin
 * only — Stripe platform credentials are RMS-level.
 */
export async function syncStripePlansAction(
  _prev: SyncStripePlansState,
  _formData: FormData,
): Promise<SyncStripePlansState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') return { error: 'forbidden' }

  try {
    const report = await syncStripePlans()
    revalidatePath('/admin/billing')
    return { report }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown'
    return { error: msg }
  }
}

export type PromoActionState = { error?: string; ok?: boolean }

/**
 * Puts a store on the promo ("Promotional 2027") or takes it off — only
 * through tenant_promo_price_set() (guarded, audited): refused without a
 * state, past the state's limit or after the offer closed. A store already
 * subscribed moves to the promo price on its next plan change, not by itself.
 * Superadmin only.
 */
export async function setPromoPriceAction(tenantId: string, on: boolean): Promise<PromoActionState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') return { error: 'forbidden' }
  if (!tenantId || typeof on !== 'boolean') return { error: 'bad_request' }

  const { error } = await createAdminClient().rpc('tenant_promo_price_set', {
    p_tenant: tenantId,
    p_on: on,
    p_actor: ctx.userId,
    p_reason: 'superadmin',
  })
  if (error) {
    console.error('[admin.billing] promo price', error.message)
    const known = /promo_price_limit:[^\s]+|promo_price_closed:[^\s]+|promo_price_no_state|tenant_not_found/.exec(error.message)
    return { error: known ? known[0] : 'failed' }
  }
  revalidatePath('/admin/billing')
  return { ok: true }
}

/** A promo review received (Capterra or Sol's website) — tenant_promo_review_set(). Superadmin only. */
export async function setPromoReviewAction(
  tenantId: string,
  kind: 'capterra' | 'website',
  received: boolean,
): Promise<PromoActionState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') return { error: 'forbidden' }
  if (!tenantId || (kind !== 'capterra' && kind !== 'website') || typeof received !== 'boolean') {
    return { error: 'bad_request' }
  }
  const { error } = await createAdminClient().rpc('tenant_promo_review_set', {
    p_tenant: tenantId,
    p_kind: kind,
    p_on: received,
    p_actor: ctx.userId,
  })
  if (error) {
    console.error('[admin.billing] promo review', error.message)
    return { error: 'failed' }
  }
  revalidatePath('/admin/billing')
  return { ok: true }
}

/** The promo's name, stores per state, months and last day to join (platform_settings 'promo'). Superadmin only. */
export async function setPromoSettingsAction(input: {
  name: string
  perState: number
  months: number
  openUntil: string
  /** Where to leave each review (https or empty), sent in the reminder email. */
  reviewCapterraUrl: string
  reviewWebsiteUrl: string
}): Promise<PromoActionState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') return { error: 'forbidden' }
  const name = String(input.name ?? '').trim()
  const openUntil = String(input.openUntil ?? '').trim()
  const okInt = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max
  if (name.length < 2 || name.length > 60) return { error: 'bad_name' }
  if (!okInt(input.perState, 9999)) return { error: 'bad_limit' }
  if (!okInt(input.months, 120)) return { error: 'bad_months' }
  if (openUntil !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(openUntil)) return { error: 'bad_date' }

  const capterra = String(input.reviewCapterraUrl ?? '').trim()
  const website = String(input.reviewWebsiteUrl ?? '').trim()
  if ((capterra && !cleanReviewUrl(capterra)) || (website && !cleanReviewUrl(website))) return { error: 'bad_url' }

  const value = {
    name,
    per_state: input.perState,
    months: input.months,
    open_until: openUntil || null,
    review_capterra_url: cleanReviewUrl(capterra),
    review_website_url: cleanReviewUrl(website),
  }
  const admin = createAdminClient()
  const { data: before } = await admin.from('platform_settings').select('value').eq('key', 'promo').maybeSingle()
  const { error } = await admin
    .from('platform_settings')
    .upsert({ key: 'promo', value, updated_by: ctx.userId }, { onConflict: 'key' })
  if (error) {
    console.error('[admin.billing] promo settings', error.message)
    return { error: 'failed' }
  }
  await logPlatformAudit({
    userId: ctx.userId,
    action: 'promo_settings',
    tableName: 'platform_settings',
    changes: { from: before?.value ?? null, to: value },
  })
  revalidatePath('/admin/billing')
  return { ok: true }
}
