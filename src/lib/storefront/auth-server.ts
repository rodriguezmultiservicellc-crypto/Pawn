import 'server-only'

/**
 * Who is calling the Storefront API: one call to storefront_authenticate()
 * checks the token (live, its site live, its shop active) AND counts the
 * request against the token's per-minute limit (patches/0253).
 *
 * Only the SHA-256 of the token leaves this file; the token itself is never
 * logged or stored.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { bearerToken, hashStorefrontToken } from './tokens'
import { STOREFRONT_LIMITS } from './validation'

export type StorefrontAuth = { tokenId: string; siteId: string; tenantId: string }

export type AuthResult =
  | { kind: 'ok'; auth: StorefrontAuth }
  | { kind: 'unauthorized' }
  | { kind: 'rate_limited'; retryAfter: number }
  /** The shop's Sol subscription ended (patches/0257 billing_suspended_at): the website is off. */
  | { kind: 'suspended' }
  /** Sol has not approved this website going live (patches/0265): pending, declined or withdrawn. */
  | { kind: 'not_approved' }
  /** The token belongs to a website the owner deleted (T-5): final, 410. */
  | { kind: 'site_deleted' }

export async function authenticateStorefront(header: string | null, bucket: 'read' | 'write'): Promise<AuthResult> {
  const token = bearerToken(header)
  if (!token) return { kind: 'unauthorized' }
  const { data, error } = await createAdminClient().rpc('storefront_authenticate', {
    p_token_hash: hashStorefrontToken(token),
    p_bucket: bucket,
    p_limit: STOREFRONT_LIMITS[bucket],
  })
  // A failed check is a 500, never a pass and never "unauthorized".
  if (error) throw new Error(`storefront_authenticate: ${error.message}`)
  const row = data?.[0]
  if (!row) return (await tokenOfDeletedSite(token)) ? { kind: 'site_deleted' } : { kind: 'unauthorized' }
  if (!row.o_allowed) return { kind: 'rate_limited', retryAfter: Math.max(1, row.o_retry_after) }
  // A site suspended for billing (the shop's Sol subscription ended; lifted by
  // a new subscription or by making the shop complimentary) answers nothing.
  const { data: site, error: sErr } = await createAdminClient()
    .from('storefront_sites')
    .select('billing_suspended_at, approval')
    .eq('id', row.o_site_id)
    .eq('tenant_id', row.o_tenant_id)
    .maybeSingle()
  if (sErr) throw new Error(`storefront_sites: ${sErr.message}`)
  if (!site) return { kind: 'unauthorized' }
  // A token exists only for an approved site (patches/0265), but an approval
  // can be withdrawn: that site answers nothing until Sol approves it again.
  if (site.approval !== 'approved') return { kind: 'not_approved' }
  if (site.billing_suspended_at) return { kind: 'suspended' }
  return { kind: 'ok', auth: { tokenId: row.o_token_id, siteId: row.o_site_id, tenantId: row.o_tenant_id } }
}

/**
 * A token storefront_authenticate() refused: is it one of a website the owner
 * DELETED (T-5)? Then the answer is final (410 site_deleted), not 401 — a
 * revoked or unknown token stays 401. Revoked or not, every token of a deleted
 * site counts (deleting revokes them). A failed read throws (500), never a guess.
 */
async function tokenOfDeletedSite(token: string): Promise<boolean> {
  const admin = createAdminClient()
  const { data: tok, error } = await admin
    .from('storefront_tokens')
    .select('site_id, tenant_id')
    .eq('token_hash', hashStorefrontToken(token))
    .maybeSingle()
  if (error) throw new Error(`storefront_tokens: ${error.message}`)
  if (!tok) return false
  const { data: site, error: sErr } = await admin
    .from('storefront_sites')
    .select('deleted_at')
    .eq('id', tok.site_id)
    .eq('tenant_id', tok.tenant_id)
    .maybeSingle()
  if (sErr) throw new Error(`storefront_sites: ${sErr.message}`)
  return !!site?.deleted_at
}
