import 'server-only'

/**
 * The Storefront API sandbox, database + email + Stripe side (patches/0267).
 * Service role; everything here touches the DEMO shop only (the database
 * functions find it themselves: storefront_sandbox_tenant()).
 *
 * - requestSandboxToken: /developers/sandbox's form → storefront_sandbox_request
 *   (rate limits) → the one-time link emailed (sendPlatformEmail, logged on the
 *   demo shop). Only the SHA-256 of the code and of the IP are stored.
 * - claimSandboxToken: the link's button → storefront_sandbox_claim → the
 *   `sf_test_` token, returned ONCE.
 * - resetSandbox: the nightly cron — pending demo orders released (their Stripe
 *   TEST session expired first), the demo shop's sales voided and pieces back
 *   (storefront_sandbox_reset), demo websites' webhooks older than a week
 *   removed.
 */

import { createHash, randomBytes } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendPlatformEmail } from '@/lib/email/platform'
import { appBaseUrl, closeOrderCheckoutSession, releaseOrder } from '@/lib/store/orders'
import { makeStorefrontToken } from './tokens'
import { clearSiteWebhook } from './webhook-server'
import { sandboxClaimUrl, sandboxEmail, webhookExpired, type SandboxForm } from './sandbox'

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')

/** The IP is never stored: only this hash, to count requests per address. */
export function ipFingerprint(ip: string): string {
  return sha256(`sol-storefront-sandbox:${ip.trim().toLowerCase()}`)
}

export async function sandboxTenantId(): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc('storefront_sandbox_tenant')
  if (error) throw new Error(`storefront_sandbox_tenant: ${error.message}`)
  return data ?? null
}

export type SandboxRequestResult = 'sent' | 'rate_limited' | 'unavailable' | 'email_failed'

export async function requestSandboxToken(args: { form: SandboxForm; ip: string; lang: 'en' | 'es' }): Promise<SandboxRequestResult> {
  const tenantId = await sandboxTenantId()
  if (!tenantId) return 'unavailable'
  const code = randomBytes(32).toString('base64url')
  const { data, error } = await createAdminClient().rpc('storefront_sandbox_request', {
    p_email: args.form.email,
    p_purpose: args.form.purpose,
    p_host: args.form.host,
    p_ip_hash: ipFingerprint(args.ip),
    p_code_hash: sha256(code),
  })
  if (error) {
    if (error.message.includes('sandbox_missing')) return 'unavailable'
    throw new Error(`storefront_sandbox_request: ${error.message}`)
  }
  if (data === 'rate_limited') return 'rate_limited'
  if (data !== 'ok') throw new Error(`storefront_sandbox_request: unknown answer ${String(data)}`)
  const msg = sandboxEmail({ link: sandboxClaimUrl(appBaseUrl(), code, args.lang), host: args.form.host })
  const sent = await sendPlatformEmail({ tenantId, to: args.form.email, kind: 'storefront_sandbox_verify', ...msg })
  if (!sent.ok) {
    console.warn('[storefront.sandbox] link email not sent', sent.reason)
    return 'email_failed'
  }
  return 'sent'
}

export type SandboxClaim =
  | { ok: true; token: string; host: string; email: string }
  | { ok: false; error: 'invalid' | 'unavailable' }

export async function claimSandboxToken(code: string): Promise<SandboxClaim> {
  const made = makeStorefrontToken('test')
  const { data, error } = await createAdminClient().rpc('storefront_sandbox_claim', {
    p_code_hash: sha256(code),
    p_token_hash: made.hash,
    p_token_hint: made.hint,
  })
  if (error) {
    if (error.message.includes('sandbox_code_invalid')) return { ok: false, error: 'invalid' }
    if (error.message.includes('sandbox_missing')) return { ok: false, error: 'unavailable' }
    throw new Error(`storefront_sandbox_claim: ${error.message}`)
  }
  const row = data?.[0]
  if (!row) throw new Error('storefront_sandbox_claim: no answer')
  return { ok: true, token: made.token, host: row.o_host, email: row.o_email }
}

export type SandboxResetReport = {
  sandbox: boolean
  ordersReleased: number
  orderFailures: number
  webhooksRemoved: number
  db: Record<string, unknown> | null
}

/** The nightly reset. Throws on a failed read (the cron answers 500 → System health). */
export async function resetSandbox(now = new Date()): Promise<SandboxResetReport> {
  const tenantId = await sandboxTenantId()
  const report: SandboxResetReport = { sandbox: !!tenantId, ordersReleased: 0, orderFailures: 0, webhooksRemoved: 0, db: null }
  if (!tenantId) return report
  const admin = createAdminClient()

  // 1. Unpaid demo orders: the Stripe TEST session is closed first (a session
  //    nobody can match must never stay payable), then the pieces go back.
  const { data: pending, error: pErr } = await admin
    .from('online_orders')
    .select('id, stripe_session_id')
    .eq('tenant_id', tenantId)
    .eq('status', 'pending_payment')
    .limit(1000)
  if (pErr) throw new Error(`online_orders: ${pErr.message}`)
  for (const o of pending ?? []) {
    try {
      // Paid at Stripe (the webhook books it) or Stripe not answering: left for tomorrow.
      const closed = o.stripe_session_id ? await closeOrderCheckoutSession(tenantId, o.id) : 'closed'
      if (closed !== 'closed') {
        report.orderFailures++
        continue
      }
      if (await releaseOrder(tenantId, o.id, 'cancelled')) report.ordersReleased++
    } catch (e) {
      report.orderFailures++
      console.error('[storefront.sandbox] reset: order not released', o.id, e instanceof Error ? e.message : e)
    }
  }

  // 2. Sales voided, pieces back (the database, demo shop only).
  const { data: db, error: rErr } = await admin.rpc('storefront_sandbox_reset')
  if (rErr) throw new Error(`storefront_sandbox_reset: ${rErr.message}`)
  report.db = (db ?? null) as Record<string, unknown> | null

  // 3. A demo website's webhook lives a week: no ping goes on forever to an
  //    address a developer left behind.
  const { data: sites, error: sErr } = await admin
    .from('storefront_sites')
    .select('id, webhook_secret_set_at')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .not('webhook_url', 'is', null)
    .limit(1000)
  if (sErr) throw new Error(`storefront_sites: ${sErr.message}`)
  for (const s of sites ?? []) {
    if (!webhookExpired(s.webhook_secret_set_at, now)) continue
    const r = await clearSiteWebhook(tenantId, s.id)
    if (r.ok) report.webhooksRemoved++
    else console.error('[storefront.sandbox] reset: webhook not removed', s.id, r.error)
  }
  return report
}
