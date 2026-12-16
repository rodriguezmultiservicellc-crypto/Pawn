import 'server-only'

/**
 * Connecting a WooCommerce site to a Sol shop, and everything an owner does
 * on Settings → Integrations → WooCommerce (patches/0283, rule 73). Callers
 * check the person FIRST (owner / chain_admin — a login + a bill, like
 * Shopify; link by SKU: 'integrations.channels'); everything here uses the
 * service role after that.
 *
 * The life of a connection (sales_channels, one WooCommerce row per Sol shop):
 *   connect  → the address cleaned (cleanSiteUrl), the site checked with the
 *              pasted keys (checkSite: API, keys, USD, write), the keys +
 *              a NEW webhook secret into the Vault, the row (disconnected,
 *              not billed) → billing FIRST (rule 70, nextChannels +1) →
 *              'connected' → Sol's webhooks on the site (a failure = 'error';
 *              Test connection and the nightly check make them again).
 *   disconnect → every product Sol kept set to 0 on the site, Sol's webhooks
 *              deleted, the keys + secret cleared, the row 'disconnected',
 *              billing (a removal is never refused).
 */

import { randomBytes } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { getTenantSecret, setTenantSecret } from '@/lib/secrets/vault'
import { changeSitesWithBilling, type BillingRefusal } from '@/lib/saas/addons-server'
import type { LinkSkip } from '../shopify/ops'
import { cleanSiteUrl, isConsumerKey, isConsumerSecret, wooWebhookPath, type WooCall } from './config'
import { wooCaller } from './http-server'
import { allWooProducts, checkSite, deleteWooWebhooks, ensureWooWebhooks, sortWooProducts, zeroWooStock, type WooWebhookReport } from './ops'

type Admin = ReturnType<typeof createAdminClient>

export type WooChannelRow = {
  id: string
  tenantId: string
  status: 'connected' | 'error' | 'disconnected'
  siteUrl: string | null
  hasKeys: boolean
  connectedAt: string | null
  lastOkAt: string | null
  lastError: string | null
  ordersPolledAt: string | null
  reconciledAt: string | null
  reconcileReport: unknown
}

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3060').replace(/\/+$/, '')
}

/** Where this channel's webhooks are delivered (the id in the path, the signature proves it). */
export function wooDeliveryUrl(channelId: string): string {
  return `${appUrl()}${wooWebhookPath(channelId)}`
}

export async function loadWooChannel(tenantId: string, admin: Admin = createAdminClient()): Promise<WooChannelRow | null> {
  const { data, error } = await admin
    .from('sales_channels')
    .select('id, tenant_id, status, shop_domain, connected_at, last_ok_at, last_error, orders_polled_at, reconciled_at, reconcile_report')
    .eq('tenant_id', tenantId)
    .eq('kind', 'woocommerce')
    .maybeSingle()
  if (error) throw new Error(`sales_channels read: ${error.message}`)
  if (!data) return null
  const { count, error: sErr } = await admin
    .from('tenant_secrets')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('kind', 'woocommerce_consumer_secret')
  if (sErr) throw new Error(`tenant_secrets read: ${sErr.message}`)
  return {
    id: data.id,
    tenantId: data.tenant_id,
    status: data.status as WooChannelRow['status'],
    siteUrl: data.shop_domain,
    hasKeys: (count ?? 0) > 0,
    connectedAt: data.connected_at,
    lastOkAt: data.last_ok_at,
    lastError: data.last_error,
    ordersPolledAt: data.orders_polled_at,
    reconciledAt: data.reconciled_at,
    reconcileReport: data.reconcile_report,
  }
}

/** A WooCall for the shop's site with its keys from the Vault; null = no keys / no site. */
export async function wooCallFor(tenantId: string, siteUrl: string | null): Promise<WooCall | null> {
  if (!siteUrl) return null
  const [key, secret] = await Promise.all([
    getTenantSecret(tenantId, 'woocommerce_consumer_key'),
    getTenantSecret(tenantId, 'woocommerce_consumer_secret'),
  ])
  if (!key || !secret) return null
  return wooCaller({ siteUrl, key, secret })
}

async function clearSecrets(tenantId: string): Promise<void> {
  await setTenantSecret(tenantId, 'woocommerce_consumer_key', null)
  await setTenantSecret(tenantId, 'woocommerce_consumer_secret', null)
  await setTenantSecret(tenantId, 'woocommerce_webhook_secret', null)
}

/** Another Sol shop has this site connected (one site ↔ one Sol shop, the unique index of 0276). */
async function siteTakenElsewhere(tenantId: string, site: string, admin: Admin): Promise<boolean> {
  const { count, error } = await admin
    .from('sales_channels')
    .select('id', { count: 'exact', head: true })
    .eq('kind', 'woocommerce')
    .eq('shop_domain', site)
    .neq('status', 'disconnected')
    .neq('tenant_id', tenantId)
  if (error) throw new Error(`sales_channels read: ${error.message}`)
  return (count ?? 0) > 0
}

/** Sol's webhooks on the site, signed with the secret in the Vault; the row follows the result. */
async function registerWebhooks(row: WooChannelRow, call: WooCall): Promise<WooWebhookReport | null> {
  const admin = createAdminClient()
  const secret = await getTenantSecret(row.tenantId, 'woocommerce_webhook_secret')
  const r = secret ? await ensureWooWebhooks(call, wooDeliveryUrl(row.id), secret) : null
  if (!r || !r.ok || r.data.failed.length > 0) {
    const why = !secret ? 'webhooks: no_secret' : !r ? 'webhooks' : r.ok ? `webhooks: ${r.data.failed.map((f) => f.topic).join(', ')}` : `webhooks: ${r.error}`
    await admin
      .from('sales_channels')
      .update({ status: 'error', last_error: why.slice(0, 500), last_error_at: new Date().toISOString() })
      .eq('id', row.id)
      .neq('status', 'disconnected')
    return r && r.ok ? r.data : null
  }
  await admin
    .from('sales_channels')
    .update({ status: 'connected', last_error: null, last_error_at: null })
    .eq('id', row.id)
    .eq('status', 'error')
    .like('last_error', 'webhooks%')
  return r.data
}

export type ConnectResult =
  | { ok: true; webhooks: 'ok' | 'failed' }
  | {
      ok: false
      error:
        | 'bad_site'
        | 'bad_key'
        | 'bad_secret'
        | 'site_taken'
        | 'other_site_connected'
        | 'api_not_found'
        | 'bad_keys'
        | 'currency_not_usd'
        | 'read_only_key'
        | 'site_unavailable'
        | 'save_failed'
        | BillingRefusal
        | string
    }

/** Connect (or re-key the same site): check, keep the keys, bill, connect, webhooks. */
export async function connectWoo(args: { tenantId: string; userId: string; site: unknown; key: unknown; secret: unknown }): Promise<ConnectResult> {
  const site = cleanSiteUrl(args.site)
  if (!site) return { ok: false, error: 'bad_site' }
  const key = typeof args.key === 'string' ? args.key.trim() : ''
  const secret = typeof args.secret === 'string' ? args.secret.trim() : ''
  if (!isConsumerKey(key)) return { ok: false, error: 'bad_key' }
  if (!isConsumerSecret(secret)) return { ok: false, error: 'bad_secret' }

  const admin = createAdminClient()
  if (await siteTakenElsewhere(args.tenantId, site, admin)) return { ok: false, error: 'site_taken' }
  const existing = await loadWooChannel(args.tenantId, admin)
  if (existing && existing.status !== 'disconnected' && existing.siteUrl && existing.siteUrl !== site) {
    return { ok: false, error: 'other_site_connected' }
  }

  const call = wooCaller({ siteUrl: site, key, secret })
  const check = await checkSite(call)
  if (!check.ok) {
    console.warn('[woo.connect] check', check.error)
    return { ok: false, error: check.retryable ? 'site_unavailable' : check.error }
  }

  const { data: row, error } = await admin
    .from('sales_channels')
    .upsert(
      {
        tenant_id: args.tenantId,
        kind: 'woocommerce',
        shop_domain: site,
        ...(existing && existing.status !== 'disconnected' ? {} : { status: 'disconnected' }),
      },
      { onConflict: 'tenant_id,kind' },
    )
    .select('id')
    .single()
  if (error || !row) {
    console.error('[woo.connect] row', error?.message)
    return { ok: false, error: 'save_failed' }
  }
  // A new webhook secret every connect: the old one (if any) dies with it.
  const hookSecret = randomBytes(32).toString('base64url')
  const s1 = await setTenantSecret(args.tenantId, 'woocommerce_consumer_key', key)
  const s2 = s1.ok ? await setTenantSecret(args.tenantId, 'woocommerce_consumer_secret', secret) : s1
  const s3 = s2.ok ? await setTenantSecret(args.tenantId, 'woocommerce_webhook_secret', hookSecret) : s2
  if (!s3.ok) {
    console.error('[woo.connect] vault', s3.error)
    return { ok: false, error: 'save_failed' }
  }

  const wasCounted = !!existing && existing.status !== 'disconnected'
  const now = new Date().toISOString()
  const written = await changeSitesWithBilling({
    tenantId: args.tenantId,
    actorId: args.userId,
    reason: 'channel_connect:woocommerce',
    next: (sites) => [...sites],
    nextChannels: (c) => (wasCounted ? c : c + 1),
    write: async () => {
      const { error: wErr } = await createAdminClient()
        .from('sales_channels')
        .update({
          status: 'connected',
          shop_domain: site,
          ...(wasCounted ? {} : { connected_at: now, connected_by: args.userId, orders_polled_at: now }),
          disconnected_at: null,
          disconnected_by: null,
          last_ok_at: now,
          last_error: null,
          last_error_at: null,
        })
        .eq('id', row.id)
      if (wErr) console.error('[woo.connect] connect write', wErr.message)
      return { ok: !wErr }
    },
  })
  if (!written.ok) {
    // Not connected: nothing of the shop's keys stays behind.
    if (!wasCounted) await clearSecrets(args.tenantId)
    return { ok: false, error: 'error' in written ? (written.error as BillingRefusal) : 'save_failed' }
  }

  const fresh = await loadWooChannel(args.tenantId)
  const hooks = fresh ? await registerWebhooks(fresh, call) : null
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'channel_connect',
    tableName: 'sales_channels',
    recordId: row.id,
    changes: {
      kind: 'woocommerce',
      step: wasCounted ? 'rekeyed' : 'connected',
      site,
      key_hint: `…${key.slice(-4)}`,
      webhooks: hooks ? { created: hooks.created, reactivated: hooks.reactivated, failed: hooks.failed.map((f) => f.topic) } : 'unreadable',
    },
  })
  return { ok: true, webhooks: hooks && hooks.failed.length === 0 ? 'ok' : 'failed' }
}

export type WooTestResult = { ok: true; created: number; reactivated: number; failed: number } | { ok: false; error: string }

/** Test connection: the site and keys still work, Sol's webhooks are there (made / switched on again). */
export async function testWooConnection(tenantId: string): Promise<WooTestResult> {
  const row = await loadWooChannel(tenantId)
  if (!row || row.status === 'disconnected') return { ok: false, error: 'not_connected' }
  const call = await wooCallFor(tenantId, row.siteUrl)
  if (!call) return { ok: false, error: 'not_connected' }
  const check = await checkSite(call)
  if (!check.ok) return { ok: false, error: check.retryable ? 'site_unavailable' : check.error }
  const hooks = await registerWebhooks(row, call)
  if (!hooks) return { ok: false, error: 'webhooks_unreadable' }
  await createAdminClient().from('sales_channels').update({ last_ok_at: new Date().toISOString() }).eq('id', row.id)
  return { ok: true, created: hooks.created.length, reactivated: hooks.reactivated.length, failed: hooks.failed.length }
}

export type WooDisconnectResult = { ok: true; zeroed: number; webhooksRemoved: number } | { ok: false; error: string }

export async function disconnectWoo(args: { tenantId: string; userId: string | null; reason: string }): Promise<WooDisconnectResult> {
  const admin = createAdminClient()
  const row = await loadWooChannel(args.tenantId, admin)
  if (!row) return { ok: false, error: 'not_connected' }
  let zeroed = 0
  let webhooksRemoved = 0
  const call = await wooCallFor(args.tenantId, row.siteUrl)
  if (call) {
    // Nothing must stay for sale on the site once Sol stops keeping it true.
    const { data: live, error } = await admin
      .from('channel_listings')
      .select('remote_product_id')
      .eq('channel_id', row.id)
      .not('remote_product_id', 'is', null)
      .in('status', ['live', 'pending'])
      .limit(5000)
    if (error) return { ok: false, error: 'read_failed' }
    zeroed = await zeroWooStock(call, (live ?? []).map((l) => l.remote_product_id!).filter(Boolean))
    webhooksRemoved = await deleteWooWebhooks(call, wooDeliveryUrl(row.id))
  }
  await clearSecrets(args.tenantId)

  const written = await changeSitesWithBilling({
    tenantId: args.tenantId,
    actorId: args.userId,
    reason: 'channel_disconnect:woocommerce',
    next: (sites) => [...sites],
    nextChannels: (c) => (row.status === 'disconnected' ? c : c - 1),
    onlyRemoves: true,
    write: async () => {
      const { error } = await admin
        .from('sales_channels')
        .update({ status: 'disconnected', disconnected_at: new Date().toISOString(), disconnected_by: args.userId, last_error: null, last_error_at: null })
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
      kind: 'woocommerce',
      site: row.siteUrl,
      reason: args.reason.slice(0, 300),
      pieces_set_to_zero: zeroed,
      webhooks_removed: webhooksRemoved,
      keys_worked: !!call,
    },
  })
  return { ok: true, zeroed, webhooksRemoved }
}

export type WooLinkReport = {
  linked: number
  already: number
  notInSol: Array<{ sku: string }>
  notForSale: Array<{ sku: string }>
  taken: Array<{ sku: string }>
  skipped: LinkSkip[]
  complete: boolean
}

/** Link the site's products to Sol pieces by EXACT SKU (never guessed, never imported). */
export async function linkWooBySku(args: { tenantId: string; userId: string }): Promise<{ ok: true; report: WooLinkReport } | { ok: false; error: string }> {
  const row = await loadWooChannel(args.tenantId)
  if (!row || row.status === 'disconnected') return { ok: false, error: 'not_connected' }
  const call = await wooCallFor(args.tenantId, row.siteUrl)
  if (!call) return { ok: false, error: 'not_connected' }
  const all = await allWooProducts(call)
  if (!all.ok) return { ok: false, error: all.retryable ? 'site_unavailable' : all.error }
  const { candidates, skipped } = sortWooProducts(all.data.rows)
  const report: WooLinkReport = { linked: 0, already: 0, notInSol: [], notForSale: [], taken: [], skipped, complete: all.data.complete }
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
      kind: 'woocommerce',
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
