'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { setSubscriptionCancelAtPeriodEnd } from '@/lib/stripe/saas'
import { platformStripeReady } from '@/lib/saas/addons-server'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { sendOperatorEmail } from '@/lib/email/platform'

export type CancelResult =
  | { ok: true; endsAt: string | null }
  | { ok: false; error: 'no_subscription' | 'by_hand' | 'ended' | 'stripe_not_set_up' | 'failed' }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Self-service cancel (Eddy, 2026-12-17). Owner / chain_admin only. `cancel`
 * true = the subscription ends at the end of the period already paid (the
 * store works as usual until then; nothing is refunded or charged); false =
 * take the cancellation back while that period still runs. Stripe FIRST,
 * then Sol's own row (the webhook writes the same). A subscription Sol set
 * by hand (no Stripe id) cannot be cancelled here: `by_hand`.
 * Sol's contact email is told (never blocks the cancel).
 */
export async function setSubscriptionCancelAction(cancel: boolean, reasonIn?: string): Promise<CancelResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireOwner(ctx.tenantId)
  const tenantId = ctx.tenantId
  if (typeof cancel !== 'boolean') return { ok: false, error: 'failed' }
  const reason = typeof reasonIn === 'string' ? reasonIn.trim().slice(0, 500) : ''

  const admin = createAdminClient()
  const { data: sub, error } = await admin
    .from('tenant_subscriptions')
    .select('stripe_subscription_id, status, cancel_at_period_end, current_period_end, trial_ends_at')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!sub) return { ok: false, error: 'no_subscription' }
  if (!sub.stripe_subscription_id) return { ok: false, error: 'by_hand' }
  if (sub.status === 'cancelled' || sub.status === 'incomplete_expired') return { ok: false, error: 'ended' }
  if (!platformStripeReady()) return { ok: false, error: 'stripe_not_set_up' }
  const endsAt = sub.current_period_end ?? sub.trial_ends_at ?? null
  if (sub.cancel_at_period_end === cancel) return { ok: true, endsAt }

  try {
    await setSubscriptionCancelAtPeriodEnd({
      subscriptionId: sub.stripe_subscription_id,
      cancel,
      // One key per press: cancel → keep → cancel within a day must each reach Stripe.
      idempotencyKey: `sol_cancel_${sub.stripe_subscription_id}_${cancel ? 'on' : 'off'}_${randomUUID()}`,
    })
  } catch (e) {
    console.error('[billing.cancel] stripe', tenantId, e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }

  // The webhook writes the same; this makes the page right at once.
  const { error: wErr } = await admin.from('tenant_subscriptions').update({ cancel_at_period_end: cancel }).eq('tenant_id', tenantId)
  if (wErr) console.error('[billing.cancel] local row', tenantId, wErr.message)

  await logAudit({
    tenantId,
    userId,
    action: 'tenant_subscription_cancel',
    tableName: 'tenant_subscriptions',
    recordId: tenantId,
    changes: { cancel_at_period_end: cancel, ends_at: endsAt, reason: reason || null, stripe_subscription_id: sub.stripe_subscription_id },
  })

  // Tell Sol (best effort).
  try {
    const [contact, tenant] = await Promise.all([
      getPlatformContact(),
      admin.from('tenants').select('name, dba').eq('id', tenantId).maybeSingle(),
    ])
    if (contact.email) {
      const store = tenant.data?.dba?.trim() || tenant.data?.name || tenantId
      const subject = cancel ? `Cancellation: ${store}` : `Cancellation taken back: ${store}`
      const text = cancel
        ? `${store} set its Sol subscription to cancel at the end of the period${endsAt ? ` (${endsAt.slice(0, 10)})` : ''}.\n\nReason given: ${reason || '(none)'}\n\nStore id: ${tenantId}`
        : `${store} took its cancellation back: the subscription continues.\n\nStore id: ${tenantId}`
      await sendOperatorEmail({ to: contact.email, subject, text, html: `<p>${esc(text).replace(/\n/g, '<br>')}</p>` })
    }
  } catch (e) {
    console.error('[billing.cancel] operator email', e instanceof Error ? e.message : e)
  }

  revalidatePath('/billing')
  return { ok: true, endsAt }
}
