import 'server-only'

/**
 * A Shopify channel's tokens (patches/0276). The values live ONLY in the
 * Vault (kinds shopify_access_token / shopify_refresh_token, one Shopify
 * channel per Sol shop) — never in a table, a log or an audit row. Their
 * clocks are on sales_channels (token_expires_at, refresh_expires_at).
 *
 * Expiring offline tokens: the access token lasts an hour; it is refreshed
 * 5 minutes before. The refresh token ROTATES on every refresh and an older
 * one dies as soon as the newer one is used — so two servers must never
 * refresh at once: the one that wins the lease (token_refresh_lease_until,
 * a conditional update) refreshes, the others wait for it and read the new
 * token. A refresh token Shopify refuses (401) = the owner connects again:
 * the channel goes to 'error' ("connect again"), the tokens are cleared.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret, setTenantSecret } from '@/lib/secrets/vault'
import { logAudit } from '@/lib/audit'
import type { ChannelConnection } from '../types'
import { shopifyAppConfig } from './config'
import { needsRefresh, refreshTokens, type FetchLike, type TokenSet } from './oauth'

const LEASE_MS = 30_000
const WAIT_STEP_MS = 1_500
const WAIT_STEPS = 6

/** The platform fetch as the shopify/ modules take it. */
export const serverFetch: FetchLike = async (url, init) => {
  const res = await fetch(url, { ...init, cache: 'no-store', redirect: 'error' })
  return { status: res.status, text: () => res.text() }
}

export async function storeTokens(tenantId: string, channelId: string, t: TokenSet): Promise<void> {
  // Refresh token first: if the access token write fails, the next call refreshes.
  const r1 = await setTenantSecret(tenantId, 'shopify_refresh_token', t.refreshToken)
  if (!r1.ok) throw new Error('vault_write_failed')
  const r2 = await setTenantSecret(tenantId, 'shopify_access_token', t.accessToken)
  if (!r2.ok) throw new Error('vault_write_failed')
  const { error } = await createAdminClient()
    .from('sales_channels')
    .update({
      token_expires_at: new Date(t.expiresAtMs).toISOString(),
      refresh_expires_at: new Date(t.refreshExpiresAtMs).toISOString(),
      token_refresh_lease_until: null,
    })
    .eq('id', channelId)
    .eq('tenant_id', tenantId)
  if (error) throw new Error(`sales_channels token clock: ${error.message}`)
}

export async function clearTokens(tenantId: string): Promise<void> {
  await setTenantSecret(tenantId, 'shopify_access_token', null)
  await setTenantSecret(tenantId, 'shopify_refresh_token', null)
}

async function readClock(channelId: string): Promise<{ expiresAtMs: number | null; leaseUntilMs: number | null }> {
  const { data, error } = await createAdminClient()
    .from('sales_channels')
    .select('token_expires_at, token_refresh_lease_until')
    .eq('id', channelId)
    .maybeSingle()
  if (error) throw new Error(`sales_channels read: ${error.message}`)
  return {
    expiresAtMs: data?.token_expires_at ? Date.parse(data.token_expires_at) : null,
    leaseUntilMs: data?.token_refresh_lease_until ? Date.parse(data.token_refresh_lease_until) : null,
  }
}

async function readAccess(tenantId: string): Promise<string | null> {
  const r = await readTenantSecret(tenantId, 'shopify_access_token')
  if (!r.ok) throw new Error('vault_read_failed')
  return r.value
}

/** Take the refresh lease (true = this server refreshes). */
async function claimLease(channelId: string): Promise<boolean> {
  const now = new Date()
  const { data, error } = await createAdminClient()
    .from('sales_channels')
    .update({ token_refresh_lease_until: new Date(now.getTime() + LEASE_MS).toISOString() })
    .eq('id', channelId)
    .or(`token_refresh_lease_until.is.null,token_refresh_lease_until.lt.${now.toISOString()}`)
    .select('id')
  if (error) throw new Error(`token lease: ${error.message}`)
  return (data ?? []).length === 1
}

async function markReconnect(conn: ChannelConnection): Promise<void> {
  await clearTokens(conn.tenantId)
  await createAdminClient()
    .from('sales_channels')
    .update({
      status: 'error',
      last_error: 'reconnect_needed',
      last_error_at: new Date().toISOString(),
      token_expires_at: null,
      token_refresh_lease_until: null,
    })
    .eq('id', conn.id)
    .neq('status', 'disconnected')
  await logAudit({
    tenantId: conn.tenantId,
    userId: null,
    action: 'channel_token_refused',
    tableName: 'sales_channels',
    recordId: conn.id,
    changes: { shop_domain: conn.shopDomain },
  })
}

/**
 * A live access token for the channel, refreshed when due. null = there is
 * none (never connected, or Shopify refused the refresh: connect again).
 * Throws when it cannot tell (Vault / database unreadable, Shopify not
 * answering) — the caller retries later.
 */
export async function shopifyAccessToken(conn: ChannelConnection, fetchFn: FetchLike = serverFetch): Promise<string | null> {
  const clock = await readClock(conn.id)
  if (!needsRefresh(clock.expiresAtMs, Date.now())) return readAccess(conn.tenantId)

  const cfg = shopifyAppConfig()
  if (!cfg || !conn.shopDomain) return null
  if (!(await claimLease(conn.id))) {
    // Another server is refreshing: wait for its new token.
    for (let i = 0; i < WAIT_STEPS; i++) {
      await new Promise((r) => setTimeout(r, WAIT_STEP_MS))
      const c = await readClock(conn.id)
      if (!needsRefresh(c.expiresAtMs, Date.now())) return readAccess(conn.tenantId)
      if (!c.leaseUntilMs || c.leaseUntilMs < Date.now()) break
    }
    // Still not fresh: the old token may still have minutes left.
    if (clock.expiresAtMs && clock.expiresAtMs > Date.now() + 30_000) return readAccess(conn.tenantId)
    throw new Error('token_refresh_busy')
  }

  const refresh = await readTenantSecret(conn.tenantId, 'shopify_refresh_token')
  if (!refresh.ok) throw new Error('vault_read_failed')
  if (!refresh.value) return null
  const r = await refreshTokens(fetchFn, cfg, conn.shopDomain, refresh.value, Date.now())
  if (!r.ok) {
    if (r.dead) {
      await markReconnect(conn)
      return null
    }
    await createAdminClient().from('sales_channels').update({ token_refresh_lease_until: null }).eq('id', conn.id)
    throw new Error(`token_refresh_failed:${r.error}`)
  }
  await storeTokens(conn.tenantId, conn.id, r.tokens)
  return r.tokens.accessToken
}

/** Shopify said 401 to a call with a token Sol thought live: refresh on the next call. */
export async function expireAccessToken(conn: ChannelConnection): Promise<void> {
  await createAdminClient().from('sales_channels').update({ token_expires_at: null }).eq('id', conn.id)
}
