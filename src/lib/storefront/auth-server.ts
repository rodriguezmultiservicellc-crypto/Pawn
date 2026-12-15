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
  if (!row) return { kind: 'unauthorized' }
  if (!row.o_allowed) return { kind: 'rate_limited', retryAfter: Math.max(1, row.o_retry_after) }
  return { kind: 'ok', auth: { tokenId: row.o_token_id, siteId: row.o_site_id, tenantId: row.o_tenant_id } }
}
