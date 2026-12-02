/**
 * Which Stripe account a shop's ONLINE payments run on — pawn payoff and
 * layaway links, the website store, live sale (patches/0183). One resolver
 * for every Checkout session, so no online path picks its account on its own.
 *
 *   own_key   the shop's OWN account: its secret key from Vault, the account
 *             id read when the key was saved, and ONLY while Sol Pawn's
 *             webhook endpoint exists on that account (no endpoint = nobody
 *             would record the payment, so online payments are off).
 *   connect / platform
 *             the shop's Express account under the platform (Stripe-Account
 *             header) — as before 0183.
 *
 * `chargeAccountId` is the account the money lands in: Checkout links and
 * online orders record it, and the webhooks refuse an event from any other.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { getTenantSecret, setTenantSecret } from '@/lib/secrets/vault'
import { STRIPE_API_VERSION, stripeFetch } from './http'

export type OnlineStripe = {
  /** Connect: the Stripe-Account header. */
  accountId?: string
  /** own_key: the shop's own secret key. */
  apiKey?: string
  /** The account the payment lands in. */
  chargeAccountId: string
}

/** The events the shop's own webhook endpoint listens to. */
export const OWN_WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'checkout.session.expired',
  'payment_intent.succeeded',
] as const

/** The shop's own webhook route (src/app/api/stripe/webhook/shop/[tenantId]). */
export function ownWebhookUrl(tenantId: string): string | null {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/+$/, '')
  // Stripe can only reach a public https address.
  if (!/^https:\/\//.test(base) || /localhost|127\.0\.0\.1/.test(base)) return null
  return `${base}/api/stripe/webhook/shop/${tenantId}`
}

async function ownSettings(tenantId: string) {
  const { data, error } = await createAdminClient()
    .from('settings')
    .select('stripe_charge_mode, stripe_own_account_id, stripe_own_webhook_endpoint_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`settings_lookup_failed: ${error.message}`)
  return data
}

/**
 * Where this shop's online payments go. Throws 'tenant_stripe_not_connected'
 * when they cannot be taken (the action layer shows "pay in store").
 */
export async function onlineStripe(tenantId: string): Promise<OnlineStripe> {
  const s = await ownSettings(tenantId)
  if (s?.stripe_charge_mode === 'own_key') {
    if (!s.stripe_own_account_id || !s.stripe_own_webhook_endpoint_id) throw new Error('tenant_stripe_not_connected')
    const apiKey = await getTenantSecret(tenantId, 'stripe_own_secret_key')
    if (!apiKey) throw new Error('tenant_stripe_not_connected')
    return { apiKey, chargeAccountId: s.stripe_own_account_id }
  }

  const { data, error } = await createAdminClient()
    .from('tenant_billing_settings')
    .select('stripe_account_id, billing_enabled')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`tenant_billing_lookup_failed: ${error.message}`)
  if (!data?.stripe_account_id || data.billing_enabled === false) throw new Error('tenant_stripe_not_connected')
  return { accountId: data.stripe_account_id, chargeAccountId: data.stripe_account_id }
}

/** Non-throwing: may this shop offer online card payments right now? */
export async function onlineStripeReady(tenantId: string): Promise<boolean> {
  try {
    const t = await onlineStripe(tenantId)
    return !!t.apiKey || !!process.env.STRIPE_SECRET_KEY
  } catch {
    return false
  }
}

export type OwnWebhookResult =
  | { ok: true; endpointId: string }
  | { ok: false; error: 'no_key' | 'app_url_not_public' | 'stripe_refused' | 'save_failed'; detail?: string }

/**
 * Create Sol Pawn's webhook endpoint ON the shop's own Stripe account and
 * keep its signing secret in Vault. An endpoint made earlier for this shop is
 * removed first (best effort — it may belong to an old key). Owner actions
 * call this after the guard; it uses the service role.
 */
export async function setupOwnWebhook(tenantId: string): Promise<OwnWebhookResult> {
  const apiKey = await getTenantSecret(tenantId, 'stripe_own_secret_key')
  if (!apiKey) return { ok: false, error: 'no_key' }
  const url = ownWebhookUrl(tenantId)
  if (!url) return { ok: false, error: 'app_url_not_public' }

  const s = await ownSettings(tenantId)
  if (s?.stripe_own_webhook_endpoint_id) {
    await removeOwnWebhookEndpoint(apiKey, s.stripe_own_webhook_endpoint_id)
  }

  let endpoint: { id: string; secret?: string | null }
  try {
    const body: Record<string, string> = {
      url,
      description: 'Sol Pawn — online payments',
      'metadata[tenant_id]': tenantId,
      // Events in the version the handlers are written for, never the
      // account's default.
      api_version: STRIPE_API_VERSION,
    }
    OWN_WEBHOOK_EVENTS.forEach((e, i) => {
      body[`enabled_events[${i}]`] = e
    })
    endpoint = await stripeFetch<{ id: string; secret?: string | null }>('/webhook_endpoints', {
      method: 'POST',
      body,
      apiKey,
    })
  } catch (e) {
    return { ok: false, error: 'stripe_refused', detail: e instanceof Error ? e.message : undefined }
  }
  if (!endpoint.secret) {
    await removeOwnWebhookEndpoint(apiKey, endpoint.id)
    return { ok: false, error: 'stripe_refused', detail: 'no signing secret returned' }
  }

  const saved = await setTenantSecret(tenantId, 'stripe_webhook_secret', endpoint.secret)
  const { error } = saved.ok
    ? await createAdminClient()
        .from('settings')
        .update({ stripe_own_webhook_endpoint_id: endpoint.id })
        .eq('tenant_id', tenantId)
    : { error: { message: saved.error } }
  if (error) {
    // Never leave an endpoint whose secret we do not hold.
    await removeOwnWebhookEndpoint(apiKey, endpoint.id)
    await setTenantSecret(tenantId, 'stripe_webhook_secret', null)
    return { ok: false, error: 'save_failed', detail: error.message }
  }
  return { ok: true, endpointId: endpoint.id }
}

async function removeOwnWebhookEndpoint(apiKey: string, endpointId: string): Promise<void> {
  try {
    await stripeFetch(`/webhook_endpoints/${encodeURIComponent(endpointId)}`, { method: 'DELETE', apiKey })
  } catch (e) {
    console.warn('[stripe.own-webhook] could not remove old endpoint', endpointId, e instanceof Error ? e.message : e)
  }
}
