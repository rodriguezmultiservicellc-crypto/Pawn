import 'server-only'

/**
 * Promotional 2027's website review — the requests (rules in
 * website-review.ts). Service role: call only after the caller's check (the
 * owner's Billing page, the daily promo job).
 *
 * - `websiteReviewLink(tenantId, locale)`: the store's personal link, kept in
 *   `promo_review_invites` (one per store) and asked again only near expiry.
 * - `syncWebsiteReview(tenantId)`: asks whether the store has reviewed; when
 *   it has, records it through `tenant_promo_review_set` (the one writer of
 *   the promo's review columns; actor NULL = the system). It never UNticks a
 *   review — a "no" from the API changes nothing.
 * Neither ever throws: not set up / unreachable = null / false (the manual
 * tick on Admin > Billing still works).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import {
  INVITE_DAYS,
  inviteUsable,
  readInviteAnswer,
  readStatusAnswer,
  reviewsConfig,
  type ReviewsConfig,
} from './website-review'

type Admin = ReturnType<typeof createAdminClient>
const TIMEOUT_MS = 10_000

export function websiteReviewsReady(): boolean {
  return reviewsConfig(process.env) !== null
}

async function call(cfg: ReviewsConfig, path: string, init: { method: 'GET' | 'POST'; body?: unknown }) {
  const res = await fetch(`${cfg.base}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${cfg.key}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  return { status: res.status, body }
}

/** Record the website review (system). True when it is now recorded. */
async function recordReviewed(admin: Admin, tenantId: string): Promise<boolean> {
  const { error } = await admin.rpc('tenant_promo_review_set', {
    p_tenant: tenantId,
    p_kind: 'website',
    p_on: true,
    // The system (the generated types do not know the argument takes NULL).
    p_actor: null as unknown as string,
  })
  if (error) {
    console.error('[website-review] record', tenantId, error.message)
    return false
  }
  return true
}

/**
 * Has the store left its website review? Recorded when it has. Answers true
 * when the review is (now) on file, false otherwise — including when the API
 * is not set up or cannot be reached.
 */
export async function syncWebsiteReview(tenantId: string, admin: Admin = createAdminClient()): Promise<boolean> {
  const cfg = reviewsConfig(process.env)
  if (!cfg) return false
  try {
    const r = await call(cfg, `/api/reviews/v1/reviews?external_ref=${encodeURIComponent(tenantId)}`, { method: 'GET' })
    const a = readStatusAnswer(r.status, r.body)
    if (a.kind === 'failed') {
      console.error('[website-review] status', tenantId, a.reason)
      return false
    }
    return a.reviewed ? recordReviewed(admin, tenantId) : false
  } catch (e) {
    console.error('[website-review] status', tenantId, e instanceof Error ? e.message : e)
    return false
  }
}

/**
 * The store's personal review link, or null (not set up, already reviewed —
 * then recorded —, or the API failed). The stored link is reused until a day
 * before it expires: asking again would kill the link the store may hold.
 */
export async function websiteReviewLink(
  tenantId: string,
  locale: 'en' | 'es',
  admin: Admin = createAdminClient(),
): Promise<string | null> {
  const cfg = reviewsConfig(process.env)
  if (!cfg) return null
  try {
    const { data: kept, error } = await admin
      .from('promo_review_invites')
      .select('url, expires_at')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (error) throw new Error(`invite read: ${error.message}`)
    if (inviteUsable(kept, Date.now())) return kept!.url

    const { data: tenant, error: tErr } = await admin.from('tenants').select('name, dba').eq('id', tenantId).maybeSingle()
    if (tErr || !tenant) throw new Error(`tenant read: ${tErr?.message ?? 'not found'}`)
    const r = await call(cfg, '/api/reviews/v1/invites', {
      method: 'POST',
      body: {
        external_ref: tenantId,
        name: (tenant.dba?.trim() || tenant.name).slice(0, 120),
        locale,
        incentive: true,
        expires_in_days: INVITE_DAYS,
      },
    })
    const a = readInviteAnswer(r.status, r.body, cfg.base)
    if (a.kind === 'already_reviewed') {
      await recordReviewed(admin, tenantId)
      return null
    }
    if (a.kind === 'failed') {
      console.error('[website-review] invite', tenantId, a.reason)
      return null
    }
    const { error: wErr } = await admin
      .from('promo_review_invites')
      .upsert({ tenant_id: tenantId, url: a.url, expires_at: a.expiresAt, locale, created_at: new Date().toISOString() }, { onConflict: 'tenant_id' })
    // The link was made: hand it out even if Sol could not keep it (next time asks again).
    if (wErr) console.error('[website-review] invite write', tenantId, wErr.message)
    return a.url
  } catch (e) {
    console.error('[website-review] invite', tenantId, e instanceof Error ? e.message : e)
    return null
  }
}
