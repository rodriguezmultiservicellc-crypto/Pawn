import 'server-only'

/**
 * Connecting a Shopify store to a Sol shop, and everything an owner does on
 * Settings → Integrations → Shopify (patches/0276, rule 73). Callers check
 * the person FIRST (owner / chain_admin — a login + a bill, like Websites —
 * except link-by-SKU: 'integrations.channels'); everything here uses the
 * service role after that.
 *
 * The life of a connection (sales_channels, one Shopify row per Sol shop):
 *   OAuth done        → row 'disconnected' with the domain + tokens (Vault):
 *                       not billed, nothing published yet.
 *   location picked   → billing FIRST when it bills more (rule 70,
 *                       changeSitesWithBilling nextChannels +1), then
 *                       'connected' + location + Online Store publication,
 *                       then the webhooks (a failure = 'error', the nightly
 *                       check and Test connection make them again).
 *   disconnect        → every live piece set to 0 on Shopify, Sol's
 *                       webhooks deleted, tokens cleared, then the row
 *                       'disconnected' and billing (a removal is never refused).
 *   app uninstalled   → the same without the Shopify calls (the token is dead).
 */

import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { changeSitesWithBilling, type BillingRefusal } from '@/lib/saas/addons-server'
import type { ChannelConnection } from '../types'
import { missingScopes, shopifyAppConfig, SHOPIFY_WEBHOOK_PATH, type ShopifyAppConfig } from './config'
import { shopifyGraphql } from './graphql'
import { exchangeCode, type FetchLike } from './oauth'
import {
  allVariants,
  deleteWebhooks,
  ensureWebhooks,
  listLocations,
  onlineStorePublication,
  shopInfo,
  sortVariants,
  zeroQuantities,
  type Gql,
  type LinkSkip,
  type ShopifyLocation,
  type WebhookReport,
} from './ops'
import { clearTokens, serverFetch, shopifyAccessToken, storeTokens } from './tokens-server'

type Admin = ReturnType<typeof createAdminClient>

export type ShopifyChannelRow = {
  id: string
  tenantId: string
  status: 'connected' | 'error' | 'disconnected'
  shopDomain: string | null
  locationRef: string | null
  publicationRef: string | null
  hasToken: boolean
  connectedAt: string | null
  lastOkAt: string | null
  lastError: string | null
  reconciledAt: string | null
  reconcileReport: unknown
}

export function webhookUri(cfg: ShopifyAppConfig): string {
  return `${cfg.appUrl}${SHOPIFY_WEBHOOK_PATH}`
}

export async function loadShopifyChannel(tenantId: string, admin: Admin = createAdminClient()): Promise<ShopifyChannelRow | null> {
  const { data, error } = await admin
    .from('sales_channels')
    .select(
      'id, tenant_id, status, shop_domain, location_ref, publication_ref, token_expires_at, connected_at, last_ok_at, last_error, reconciled_at, reconcile_report',
    )
    .eq('tenant_id', tenantId)
    .eq('kind', 'shopify')
    .maybeSingle()
  if (error) throw new Error(`sales_channels read: ${error.message}`)
  if (!data) return null
  const { count, error: sErr } = await admin
    .from('tenant_secrets')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('kind', 'shopify_refresh_token')
  if (sErr) throw new Error(`tenant_secrets read: ${sErr.message}`)
  return {
    id: data.id,
    tenantId: data.tenant_id,
    status: data.status as ShopifyChannelRow['status'],
    shopDomain: data.shop_domain,
    locationRef: data.location_ref,
    publicationRef: data.publication_ref,
    hasToken: (count ?? 0) > 0,
    connectedAt: data.connected_at,
    lastOkAt: data.last_ok_at,
    lastError: data.last_error,
    reconciledAt: data.reconciled_at,
    reconcileReport: data.reconcile_report,
  }
}

function connOf(row: ShopifyChannelRow): ChannelConnection {
  return {
    id: row.id,
    tenantId: row.tenantId,
    kind: 'shopify',
    shopDomain: row.shopDomain,
    locationRef: row.locationRef,
    publicationRef: row.publicationRef,
  }
}

/** GraphQL with the channel's live token. */
export function gqlFor(row: ShopifyChannelRow, fetchFn: FetchLike = serverFetch): Gql {
  const conn = connOf(row)
  return async <T>(query: string, variables: Record<string, unknown> = {}) => {
    let token: string | null
    try {
      token = await shopifyAccessToken(conn, fetchFn)
    } catch {
      return { ok: false as const, error: 'token_read_failed', retryable: true }
    }
    if (!token || !row.shopDomain) return { ok: false as const, error: 'not_connected', retryable: false }
    return shopifyGraphql<T>(fetchFn, row.shopDomain, token, query, variables)
  }
}

/** Another Sol shop has this Shopify store connected (a webhook names its store by domain only). */
export async function shopTakenElsewhere(tenantId: string, shop: string, admin: Admin = createAdminClient()): Promise<boolean> {
  const { count, error } = await admin
    .from('sales_channels')
    .select('id', { count: 'exact', head: true })
    .eq('kind', 'shopify')
    .eq('shop_domain', shop)
    .neq('status', 'disconnected')
    .neq('tenant_id', tenantId)
  if (error) throw new Error(`sales_channels read: ${error.message}`)
  return (count ?? 0) > 0
}

export type FinishOAuthResult =
  | { ok: true; needsLocation: boolean }
  | { ok: false; error: 'not_set_up' | 'exchange_failed' | 'scopes_missing' | 'shop_taken' | 'other_store_connected' | 'save_failed' }

/** The callback after its checks (oauth.ts checkCallback): code → tokens → Vault, the row. */
export async function finishOAuth(args: {
  tenantId: string
  userId: string
  shop: string
  code: string
  fetchFn?: FetchLike
}): Promise<FinishOAuthResult> {
  const cfg = shopifyAppConfig()
  if (!cfg) return { ok: false, error: 'not_set_up' }
  const admin = createAdminClient()
  if (await shopTakenElsewhere(args.tenantId, args.shop, admin)) return { ok: false, error: 'shop_taken' }
  const existing = await loadShopifyChannel(args.tenantId, admin)
  if (existing && existing.status !== 'disconnected' && existing.shopDomain && existing.shopDomain !== args.shop) {
    return { ok: false, error: 'other_store_connected' }
  }

  const ex = await exchangeCode(args.fetchFn ?? serverFetch, cfg, args.shop, args.code, Date.now())
  if (!ex.ok) {
    console.error('[shopify.connect] token exchange', ex.error)
    return { ok: false, error: 'exchange_failed' }
  }
  if (missingScopes(ex.tokens.scope).length > 0) return { ok: false, error: 'scopes_missing' }

  // Reconnecting the same store keeps the connection (and its listings);
  // anything else waits for the location (still 'disconnected': not billed).
  const reconnect = !!existing && existing.status !== 'disconnected' && existing.shopDomain === args.shop && !!existing.locationRef
  const { data, error } = await admin
    .from('sales_channels')
    .upsert(
      {
        tenant_id: args.tenantId,
        kind: 'shopify',
        shop_domain: args.shop,
        granted_scopes: ex.tokens.scope.slice(0, 1000),
        ...(reconnect ? { status: 'connected', last_error: null, last_error_at: null } : { status: 'disconnected', location_ref: null }),
      },
      { onConflict: 'tenant_id,kind' },
    )
    .select('id')
    .single()
  if (error || !data) {
    console.error('[shopify.connect] row', error?.message)
    return { ok: false, error: 'save_failed' }
  }
  try {
    await storeTokens(args.tenantId, data.id, ex.tokens)
  } catch (e) {
    console.error('[shopify.connect] vault', e instanceof Error ? e.message : e)
    return { ok: false, error: 'save_failed' }
  }
  if (reconnect) {
    const row = await loadShopifyChannel(args.tenantId, admin)
    if (row) await registerWebhooks(row, cfg)
  }
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'channel_connect',
    tableName: 'sales_channels',
    recordId: data.id,
    changes: { kind: 'shopify', step: reconnect ? 'reauthorized' : 'authorized', shop_domain: args.shop, scopes: ex.tokens.scope },
  })
  return { ok: true, needsLocation: !reconnect }
}

export async function shopifyLocations(tenantId: string): Promise<{ ok: true; locations: ShopifyLocation[] } | { ok: false; error: string }> {
  const row = await loadShopifyChannel(tenantId)
  if (!row?.hasToken) return { ok: false, error: 'not_authorized' }
  const r = await listLocations(gqlFor(row))
  return r.ok ? { ok: true, locations: r.data } : { ok: false, error: r.error }
}

async function registerWebhooks(row: ShopifyChannelRow, cfg: ShopifyAppConfig): Promise<WebhookReport | null> {
  const r = await ensureWebhooks(gqlFor(row), webhookUri(cfg))
  const admin = createAdminClient()
  if (!r.ok || r.data.failed.length > 0) {
    const why = r.ok ? `webhooks: ${r.data.failed.map((f) => f.topic).join(', ')}` : `webhooks: ${r.error}`
    await admin
      .from('sales_channels')
      .update({ status: 'error', last_error: why.slice(0, 500), last_error_at: new Date().toISOString() })
      .eq('id', row.id)
      .neq('status', 'disconnected')
    return r.ok ? r.data : null
  }
  await admin
    .from('sales_channels')
    .update({ status: 'connected', last_error: null, last_error_at: null })
    .eq('id', row.id)
    .eq('status', 'error')
    .like('last_error', 'webhooks:%')
  return r.data
}

export type CompleteResult =
  | { ok: true; webhooks: 'ok' | 'failed' }
  | { ok: false; error: 'not_set_up' | 'not_authorized' | 'bad_location' | 'shopify_unavailable' | 'shop_taken' | 'save_failed' | BillingRefusal }

/** The owner picked the location: bill, connect, subscribe to the webhooks. */
export async function completeConnect(args: { tenantId: string; userId: string; locationId: string }): Promise<CompleteResult> {
  const cfg = shopifyAppConfig()
  if (!cfg) return { ok: false, error: 'not_set_up' }
  const row = await loadShopifyChannel(args.tenantId)
  if (!row?.hasToken || !row.shopDomain) return { ok: false, error: 'not_authorized' }
  const gql = gqlFor(row)
  const locs = await listLocations(gql)
  if (!locs.ok) return { ok: false, error: 'shopify_unavailable' }
  const loc = locs.data.find((l) => l.id === args.locationId)
  if (!loc) return { ok: false, error: 'bad_location' }
  const pub = await onlineStorePublication(gql)
  if (!pub.ok) return { ok: false, error: 'shopify_unavailable' }
  if (await shopTakenElsewhere(args.tenantId, row.shopDomain)) return { ok: false, error: 'shop_taken' }

  const wasCounted = row.status !== 'disconnected'
  const written = await changeSitesWithBilling({
    tenantId: args.tenantId,
    actorId: args.userId,
    reason: 'channel_connect:shopify',
    next: (sites) => [...sites],
    nextChannels: (c) => (wasCounted ? c : c + 1),
    write: async () => {
      const { error } = await createAdminClient()
        .from('sales_channels')
        .update({
          status: 'connected',
          location_ref: loc.id,
          publication_ref: pub.data,
          connected_at: new Date().toISOString(),
          connected_by: args.userId,
          disconnected_at: null,
          disconnected_by: null,
          last_error: null,
          last_error_at: null,
        })
        .eq('id', row.id)
      if (error) console.error('[shopify.connect] connect write', error.message)
      return { ok: !error }
    },
  })
  if (!written.ok) return { ok: false, error: 'error' in written ? (written.error as BillingRefusal) : 'save_failed' }

  const fresh = await loadShopifyChannel(args.tenantId)
  const hooks = fresh ? await registerWebhooks(fresh, cfg) : null
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'channel_connect',
    tableName: 'sales_channels',
    recordId: row.id,
    changes: {
      kind: 'shopify',
      step: 'connected',
      shop_domain: row.shopDomain,
      location: loc.name,
      online_store: pub.data ? 'yes' : 'none',
      webhooks: hooks ? { created: hooks.created, failed: hooks.failed.map((f) => f.topic) } : 'unreadable',
    },
  })
  return { ok: true, webhooks: hooks && hooks.failed.length === 0 ? 'ok' : 'failed' }
}

export type TestResult =
  | { ok: true; shopName: string; locationOk: boolean; webhooks: WebhookReport }
  | { ok: false; error: string }

/** Test connection: the token works, the location is still there, the webhooks are (made again if missing). */
export async function testConnection(tenantId: string): Promise<TestResult> {
  const cfg = shopifyAppConfig()
  if (!cfg) return { ok: false, error: 'not_set_up' }
  const row = await loadShopifyChannel(tenantId)
  if (!row?.hasToken || row.status === 'disconnected') return { ok: false, error: 'not_connected' }
  const gql = gqlFor(row)
  const info = await shopInfo(gql)
  if (!info.ok) return { ok: false, error: info.error }
  const locs = await listLocations(gql)
  if (!locs.ok) return { ok: false, error: locs.error }
  const hooks = await registerWebhooks(row, cfg)
  if (!hooks) return { ok: false, error: 'webhooks_unreadable' }
  await createAdminClient().from('sales_channels').update({ last_ok_at: new Date().toISOString() }).eq('id', row.id)
  return { ok: true, shopName: info.data.name, locationOk: locs.data.some((l) => l.id === row.locationRef), webhooks: hooks }
}

export type DisconnectResult = { ok: true; zeroed: number; webhooksRemoved: number } | { ok: false; error: string }

/** Disconnect (an owner) or the app uninstalled in Shopify (`uninstalled`: the token is already dead). */
export async function disconnectShopify(args: { tenantId: string; userId: string | null; reason: string; uninstalled?: boolean }): Promise<DisconnectResult> {
  const admin = createAdminClient()
  const row = await loadShopifyChannel(args.tenantId, admin)
  if (!row) return { ok: false, error: 'not_connected' }
  const cfg = shopifyAppConfig()
  let zeroed = 0
  let webhooksRemoved = 0
  if (!args.uninstalled && cfg && row.hasToken && row.locationRef) {
    const gql = gqlFor(row)
    // Nothing must stay for sale on Shopify once Sol stops keeping it true.
    const { data: live, error } = await admin
      .from('channel_listings')
      .select('remote_inventory_item_id')
      .eq('channel_id', row.id)
      .not('remote_inventory_item_id', 'is', null)
      .in('status', ['live', 'pending'])
      .limit(2000)
    if (error) return { ok: false, error: 'read_failed' }
    const ids = (live ?? []).map((l) => l.remote_inventory_item_id!).filter(Boolean)
    const run = randomUUID()
    zeroed = await zeroQuantities(gql, row.locationRef, ids, (i) => `sol-disconnect-${run}-${i}`)
    webhooksRemoved = await deleteWebhooks(gql, webhookUri(cfg))
  }
  await clearTokens(args.tenantId)

  const written = await changeSitesWithBilling({
    tenantId: args.tenantId,
    actorId: args.userId,
    reason: args.uninstalled ? 'channel_uninstalled:shopify' : 'channel_disconnect:shopify',
    next: (sites) => [...sites],
    nextChannels: (c) => (row.status === 'disconnected' ? c : c - 1),
    onlyRemoves: true,
    write: async () => {
      const { error } = await admin
        .from('sales_channels')
        .update({
          status: 'disconnected',
          disconnected_at: new Date().toISOString(),
          disconnected_by: args.userId,
          token_expires_at: null,
          refresh_expires_at: null,
          token_refresh_lease_until: null,
          last_error: args.uninstalled ? 'app_uninstalled' : null,
          last_error_at: args.uninstalled ? new Date().toISOString() : null,
        })
        .eq('id', row.id)
      return { ok: !error }
    },
  })
  if (!written.ok) return { ok: false, error: 'save_failed' }
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'channel_disconnect',
    tableName: 'sales_channels',
    recordId: row.id,
    changes: {
      kind: 'shopify',
      shop_domain: row.shopDomain,
      uninstalled: !!args.uninstalled,
      reason: args.reason.slice(0, 300),
      pieces_set_to_zero: zeroed,
      webhooks_removed: webhooksRemoved,
    },
  })
  return { ok: true, zeroed, webhooksRemoved }
}

export type LinkReport = {
  linked: number
  already: number
  notInSol: Array<{ sku: string }>
  notForSale: Array<{ sku: string }>
  taken: Array<{ sku: string }>
  skipped: LinkSkip[]
  complete: boolean
}

/** Link existing Shopify products to Sol pieces by EXACT SKU (never guessed, never imported). */
export async function linkBySku(args: { tenantId: string; userId: string }): Promise<{ ok: true; report: LinkReport } | { ok: false; error: string }> {
  const row = await loadShopifyChannel(args.tenantId)
  if (!row?.hasToken || row.status === 'disconnected' || !row.locationRef) return { ok: false, error: 'not_connected' }
  const all = await allVariants(gqlFor(row), row.locationRef)
  if (!all.ok) return { ok: false, error: all.error }
  const { candidates, skipped } = sortVariants(all.data.nodes)
  const report: LinkReport = { linked: 0, already: 0, notInSol: [], notForSale: [], taken: [], skipped, complete: all.data.complete }
  const admin = createAdminClient()
  for (let i = 0; i < candidates.length; i += 500) {
    const { data, error } = await admin.rpc('channel_listings_link', {
      p_tenant_id: args.tenantId,
      p_channel_id: row.id,
      p_links: candidates.slice(i, i + 500),
      p_user_id: args.userId,
    })
    if (error) return { ok: false, error: error.message }
    for (const r of data ?? []) {
      if (r.o_result === 'linked') report.linked++
      else if (r.o_result === 'already') report.already++
      else if (r.o_result === 'not_found') report.notInSol.push({ sku: r.o_sku })
      else if (r.o_result === 'not_for_sale') report.notForSale.push({ sku: r.o_sku })
      else if (r.o_result === 'taken') report.taken.push({ sku: r.o_sku })
    }
  }
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'channel_link',
    tableName: 'sales_channels',
    recordId: row.id,
    changes: {
      kind: 'shopify',
      linked: report.linked,
      already: report.already,
      not_in_sol: report.notInSol.length,
      not_for_sale: report.notForSale.length,
      taken: report.taken.length,
      skipped: report.skipped.length,
      complete: report.complete,
    },
  })
  return { ok: true, report }
}
