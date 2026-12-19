/**
 * Tenant secrets — Supabase-Vault-backed encryption-at-rest helpers.
 *
 * Wraps the `set_tenant_secret` / `get_tenant_secret` RPCs (introduced in
 * patches/0033 and reaffirmed by patches/0034) with a typed kind union, so
 * read sites get autocomplete + the misspelled-kind class of bugs is
 * caught at compile time instead of leaving secrets unreadable in prod.
 *
 * Vault is the SOLE storage for these credentials. The original plaintext
 * columns on `settings` / `tenant_billing_settings` / `tenant_ebay_credentials`
 * were dropped during the Session 25/26 cutover — there is no fallback.
 *
 * This file is server-only — the RPCs are SECURITY DEFINER and granted
 * to service_role only, so there's no client-bundle path that could
 * accidentally fan out to a browser.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

export type SecretKind =
  // settings
  | 'twilio_auth_token'
  | 'resend_api_key'
  | 'google_places_api_key'
  // orocut.com laser nameplate orders (patches/0070): the order token
  // (Bearer) and the webhook signing secret issued beside it at /account
  | 'orocut_order_token'
  | 'orocut_webhook_secret'
  // tenant_billing_settings
  | 'stripe_access_token'
  | 'stripe_refresh_token'
  | 'stripe_webhook_secret'
  // settings.stripe_charge_mode = 'own_key' (patches/0087): the shop's own
  // Stripe secret key — card charges run on the shop's account directly
  | 'stripe_own_secret_key'
  // LeadsOnline web service password (patches/0123); the store id and user
  // name are plain columns on settings
  | 'leadsonline_api_password'
  // Storefront API pings (patches/0254): one signing secret per website
  | `storefront_webhook_secret:${string}`
  // Social posting (patches/0335): the access token of one connected account
  // (Instagram now, Facebook Page later). Never a column.
  | `social_token:${string}`
  // Shopify sales channel (patches/0276): the expiring offline access token
  // (1 hour) and its refresh token (rotates on every refresh). Their clocks
  // are on sales_channels; the values live ONLY here.
  | 'shopify_access_token'
  | 'shopify_refresh_token'
  // WooCommerce sales channel (patches/0283): the REST API consumer key +
  // secret the owner pasted, and the secret Sol signs its webhooks with
  // (made by Sol, set on each webhook it creates on the site).
  | 'woocommerce_consumer_key'
  | 'woocommerce_consumer_secret'
  | 'woocommerce_webhook_secret'
  // "Set up texting" (patches/0301): the store's own Twilio SUBACCOUNT under
  // RMS's account — its auth token (given once when Sol made it; also what
  // Twilio signs that subaccount's webhooks with) and the secret of the
  // Standard API key Sol made inside it. NOT the store's own `twilio_auth_token`.
  | 'twilio_isv_auth_token'
  | 'twilio_isv_api_key_secret'
  // WhatsApp through Kapso (patches/0302): the secret Kapso signs the store's
  // number webhook with (made by Sol when the store connects).
  | 'kapso_webhook_secret'
  // RingCentral phone system (patches/0324): the store's OWN RingCentral app's
  // client secret and JWT credential (pasted by the owner), and the random
  // token Sol gives RingCentral, which it sends back on every notification.
  | 'ringcentral_client_secret'
  | 'ringcentral_jwt'
  | 'ringcentral_webhook_token'
  // tenant_ebay_credentials
  | 'ebay_access_token'
  | 'ebay_refresh_token'

/**
 * Fetch a secret from vault. Returns null on missing row, empty value,
 * or RPC error — secrets never throw to user-facing surfaces.
 */
export async function getTenantSecret(
  tenantId: string,
  kind: SecretKind,
): Promise<string | null> {
  const read = await readTenantSecret(tenantId, kind)
  return read.ok ? read.value : null
}

/**
 * The same read, saying whether it FAILED — for a caller where "not read"
 * and "not set" must not be confused (rule 53). value null = no secret.
 */
export async function readTenantSecret(
  tenantId: string,
  kind: SecretKind,
): Promise<{ ok: true; value: string | null } | { ok: false }> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('get_tenant_secret', {
    p_tenant_id: tenantId,
    p_kind: kind,
  })
  if (error) {
    console.error('[vault] get_tenant_secret failed', kind, error.message)
    return { ok: false }
  }
  if (typeof data !== 'string' || data.length === 0) return { ok: true, value: null }
  return { ok: true, value: data }
}

/**
 * Upsert a secret into vault. Empty / null value clears both vault row
 * and registry entry — operators clearing a credential expect "no
 * leftover". Returns the stable vault id (or null if cleared).
 */
export async function setTenantSecret(
  tenantId: string,
  kind: SecretKind,
  value: string | null,
): Promise<{ ok: true; vaultId: string | null } | { ok: false; error: string }> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('set_tenant_secret', {
    p_tenant_id: tenantId,
    p_kind: kind,
    p_value: value ?? '',
  })
  if (error) {
    return { ok: false, error: error.message }
  }
  return { ok: true, vaultId: typeof data === 'string' ? data : null }
}

// ── Sol's OWN secrets (patches/0337) ────────────────────────────────────────
// tenant_secrets is per store. What belongs to Sol itself — the token of one
// of its own Instagram accounts, connected on Admin > Instagram — lives in
// platform_secrets, behind the same kind of RPC pair.

// easypost_webhook_secret:<test|production> = the HMAC secret of Sol's EasyPost webhook (patches/0339).
export type PlatformSecretKind = `social_token:${string}` | `easypost_webhook_secret:${'test' | 'production'}`

/** value null = no secret; ok false = the read FAILED (rule 53: never "not set"). */
export async function readPlatformSecret(
  kind: PlatformSecretKind,
): Promise<{ ok: true; value: string | null } | { ok: false }> {
  const { data, error } = await createAdminClient().rpc('get_platform_secret', { p_kind: kind })
  if (error) {
    console.error('[vault] get_platform_secret failed', kind, error.message)
    return { ok: false }
  }
  if (typeof data !== 'string' || data.length === 0) return { ok: true, value: null }
  return { ok: true, value: data }
}

/** Empty / null clears it (the Vault row too). */
export async function setPlatformSecret(
  kind: PlatformSecretKind,
  value: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await createAdminClient().rpc('set_platform_secret', { p_kind: kind, p_value: value ?? '' })
  return error ? { ok: false, error: error.message } : { ok: true }
}

/**
 * Cheap "is this kind configured?" check that avoids decrypting the
 * secret. Reads the registry directly (no vault round-trip). Useful for
 * "(connected)" / "(not configured)" badges in the settings UI.
 */
export async function isSecretConfigured(
  tenantId: string,
  kind: SecretKind,
): Promise<boolean> {
  const admin = createAdminClient()
  const { count, error } = await admin
    .from('tenant_secrets')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('kind', kind)
  if (error) {
    console.error('[vault] isSecretConfigured failed', kind, error.message)
    return false
  }
  return (count ?? 0) > 0
}

/**
 * Bulk variant of `isSecretConfigured`. Returns the set of kinds that
 * have a row for this tenant. One query → many flags. Use this when
 * a page renders multiple "configured" badges (e.g. settings index).
 */
export async function loadConfiguredSecretKinds(
  tenantId: string,
): Promise<Set<SecretKind>> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenant_secrets')
    .select('kind')
    .eq('tenant_id', tenantId)
  if (error) {
    console.error('[vault] loadConfiguredSecretKinds failed', error.message)
    return new Set()
  }
  const out = new Set<SecretKind>()
  for (const row of data ?? []) {
    if (typeof row.kind === 'string') {
      out.add(row.kind as SecretKind)
    }
  }
  return out
}
