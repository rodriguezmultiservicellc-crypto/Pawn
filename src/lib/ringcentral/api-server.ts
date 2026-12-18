import 'server-only'

/**
 * Calls to RingCentral's REST API for ONE store (patches/0324, rule 85), with
 * the store's own credentials: client id on tenants, client secret + JWT in
 * Vault. A fixed host (platform.ringcentral.com), so plain fetch with a
 * timeout. The JWT is exchanged for a short-lived access token on every use
 * (callers are rare: Test, turning call logging on / off).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret } from '@/lib/secrets/vault'
import { compactSecret, TELEPHONY_EVENT_FILTER } from './events'

export const RINGCENTRAL_SERVER = 'https://platform.ringcentral.com'
const TIMEOUT_MS = 15_000
/** A multi-year expiry is asked; RingCentral grants what it allows and we keep its date. */
const REQUESTED_EXPIRES_IN_S = 630_720_000

export type RcError = 'not_configured' | 'not_read' | 'refused' | 'unreachable'
export type RcResult<T> = ({ ok: true } & T) | { ok: false; error: RcError; detail?: string }

async function detailOf(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error_description?: string; message?: string; error?: string; errors?: Array<{ message?: string }> }
    return (j.error_description || j.message || j.errors?.[0]?.message || j.error || '').slice(0, 300)
  } catch {
    return ''
  }
}

/** The store's credentials → an access token. */
export async function rcAccessToken(tenantId: string): Promise<RcResult<{ token: string }>> {
  const [{ data: t, error }, secret, jwt] = await Promise.all([
    createAdminClient().from('tenants').select('ringcentral_client_id').eq('id', tenantId).maybeSingle(),
    readTenantSecret(tenantId, 'ringcentral_client_secret'),
    readTenantSecret(tenantId, 'ringcentral_jwt'),
  ])
  if (error || !secret.ok || !jwt.ok) return { ok: false, error: 'not_read' }
  const clientId = compactSecret(t?.ringcentral_client_id)
  const clientSecret = compactSecret(secret.value)
  const assertion = compactSecret(jwt.value)
  if (!clientId || !clientSecret || !assertion) return { ok: false, error: 'not_configured' }
  try {
    const res = await fetch(`${RINGCENTRAL_SERVER}/restapi/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) return { ok: false, error: 'refused', detail: `${res.status} ${await detailOf(res)}`.trim() }
    const j = (await res.json()) as { access_token?: string }
    if (!j.access_token) return { ok: false, error: 'refused', detail: 'no access token' }
    return { ok: true, token: j.access_token }
  } catch (e) {
    return { ok: false, error: 'unreachable', detail: e instanceof Error ? e.message : undefined }
  }
}

async function rcCall(tenantId: string, path: string, init: { method: string; body?: unknown }): Promise<RcResult<{ res: Response }>> {
  const tok = await rcAccessToken(tenantId)
  if (!tok.ok) return tok
  try {
    const res = await fetch(`${RINGCENTRAL_SERVER}${path}`, {
      method: init.method,
      headers: { Authorization: `Bearer ${tok.token}`, ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return { ok: true, res }
  } catch (e) {
    return { ok: false, error: 'unreachable', detail: e instanceof Error ? e.message : undefined }
  }
}

/** Who the JWT signs in as: "Name (ext. 101)". */
export async function rcIdentity(tenantId: string): Promise<RcResult<{ identity: string }>> {
  const r = await rcCall(tenantId, '/restapi/v1.0/account/~/extension/~', { method: 'GET' })
  if (!r.ok) return r
  if (!r.res.ok) return { ok: false, error: 'refused', detail: `${r.res.status} ${await detailOf(r.res)}`.trim() }
  const ext = (await r.res.json().catch(() => null)) as { name?: string; extensionNumber?: string; contact?: { firstName?: string; lastName?: string } } | null
  const name = ext?.name || [ext?.contact?.firstName, ext?.contact?.lastName].filter(Boolean).join(' ') || 'RingCentral'
  const identity = `${name}${ext?.extensionNumber ? ` (ext. ${ext.extensionNumber})` : ''}`.slice(0, 200)
  return { ok: true, identity }
}

/** The account-wide call webhook, pointed at Sol with our verification token (≤ 32 characters — RingCentral's limit). */
export async function rcCreateCallSubscription(
  tenantId: string,
  address: string,
  verificationToken: string,
): Promise<RcResult<{ id: string; expiresAt: string | null }>> {
  const r = await rcCall(tenantId, '/restapi/v1.0/subscription', {
    method: 'POST',
    body: {
      eventFilters: [TELEPHONY_EVENT_FILTER],
      deliveryMode: { transportType: 'WebHook', address, verificationToken },
      expiresIn: REQUESTED_EXPIRES_IN_S,
    },
  })
  if (!r.ok) return r
  if (!r.res.ok) return { ok: false, error: 'refused', detail: `${r.res.status} ${await detailOf(r.res)}`.trim() }
  const j = (await r.res.json().catch(() => null)) as { id?: string; expirationTime?: string } | null
  if (!j?.id) return { ok: false, error: 'refused', detail: 'no subscription id' }
  return { ok: true, id: j.id, expiresAt: j.expirationTime ?? null }
}

/** Delete a subscription; already gone (404) counts as done. */
export async function rcDeleteSubscription(tenantId: string, id: string): Promise<RcResult<object>> {
  const r = await rcCall(tenantId, `/restapi/v1.0/subscription/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (!r.ok) return r
  if (!r.res.ok && r.res.status !== 404) return { ok: false, error: 'refused', detail: String(r.res.status) }
  return { ok: true }
}
