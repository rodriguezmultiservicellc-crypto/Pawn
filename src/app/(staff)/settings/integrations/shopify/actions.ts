'use server'

/**
 * Settings → Integrations → Shopify (patches/0276, rule 73).
 * Connect / pick the location / test / disconnect: owner or chain_admin of
 * the active shop (a login + a bill — not a permission key, like Websites).
 * Link existing products by SKU: 'integrations.channels' (managers by
 * default), the same key as publishing pieces.
 */

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import {
  completeConnect,
  disconnectShopify,
  linkBySku,
  shopifyLocations,
  testConnection,
  type LinkReport,
} from '@/lib/channels/shopify/connect-server'
import type { ShopifyLocation } from '@/lib/channels/shopify/ops'
import { SHOPIFY_SETTINGS_PATH } from '@/lib/channels/shopify/config'
import { cleanPicks } from '@/lib/channels/import'
import { importChannelProducts, previewChannelImport, type ImportPreview, type ImportResult } from '@/lib/channels/import-server'
import { kickChannelOutbox } from '@/lib/channels/outbox-server'

type Fail = { ok: false; error: string }

async function ownerCtx() {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return null
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') return null
  return { tenantId: ctx.tenantId, userId: ctx.userId }
}

export async function loadLocationsAction(): Promise<{ ok: true; locations: ShopifyLocation[] } | Fail> {
  const c = await ownerCtx()
  if (!c) return { ok: false, error: 'forbidden' }
  try {
    return await shopifyLocations(c.tenantId)
  } catch {
    return { ok: false, error: 'generic' }
  }
}

export async function completeConnectAction(locationId: string): Promise<{ ok: true; webhooks: 'ok' | 'failed' } | Fail> {
  const c = await ownerCtx()
  if (!c) return { ok: false, error: 'forbidden' }
  if (typeof locationId !== 'string' || !locationId.startsWith('gid://shopify/Location/') || locationId.length > 100) {
    return { ok: false, error: 'bad_location' }
  }
  try {
    const r = await completeConnect({ tenantId: c.tenantId, userId: c.userId, locationId })
    revalidatePath(SHOPIFY_SETTINGS_PATH)
    revalidatePath('/settings/integrations')
    return r
  } catch (e) {
    console.error('[shopify.complete]', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}

export async function testConnectionAction(): Promise<
  { ok: true; shopName: string; locationOk: boolean; created: number; failed: number } | Fail
> {
  const c = await ownerCtx()
  if (!c) return { ok: false, error: 'forbidden' }
  try {
    const r = await testConnection(c.tenantId)
    revalidatePath(SHOPIFY_SETTINGS_PATH)
    if (!r.ok) return r
    return { ok: true, shopName: r.shopName, locationOk: r.locationOk, created: r.webhooks.created.length, failed: r.webhooks.failed.length }
  } catch {
    return { ok: false, error: 'generic' }
  }
}

export async function disconnectAction(reason: string): Promise<{ ok: true; zeroed: number } | Fail> {
  const c = await ownerCtx()
  if (!c) return { ok: false, error: 'forbidden' }
  try {
    const r = await disconnectShopify({ tenantId: c.tenantId, userId: c.userId, reason: typeof reason === 'string' ? reason : '' })
    revalidatePath(SHOPIFY_SETTINGS_PATH)
    revalidatePath('/settings/integrations')
    return r.ok ? { ok: true, zeroed: r.zeroed } : r
  } catch {
    return { ok: false, error: 'generic' }
  }
}

export async function linkBySkuAction(): Promise<{ ok: true; report: LinkReport } | Fail> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'forbidden' }
  if (!ctx.can('integrations.channels')) return { ok: false, error: 'forbidden' }
  try {
    const r = await linkBySku({ tenantId: ctx.tenantId, userId: ctx.userId })
    revalidatePath(SHOPIFY_SETTINGS_PATH)
    return r
  } catch (e) {
    console.error('[shopify.link]', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}

// ── Import products (rule 73; Eddy, 2026-12-16) ─────────────────────────
// 'integrations.channels', like Link by SKU. The pieces are written with the
// person's own sign-in; the import reads the picked products from Shopify
// again (never the browser's copy).

export async function previewImportAction(): Promise<{ ok: true; preview: ImportPreview } | Fail> {
  const ctx = await getCtx()
  if (!ctx?.tenantId || !ctx.can('integrations.channels')) return { ok: false, error: 'forbidden' }
  try {
    return await previewChannelImport({ tenantId: ctx.tenantId, kind: 'shopify' })
  } catch (e) {
    console.error('[shopify.import.preview]', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}

export async function importProductsAction(picks: unknown): Promise<ImportResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId || !ctx.can('integrations.channels')) return { ok: false, error: 'forbidden' }
  const ids = cleanPicks('shopify', picks)
  if (!ids) return { ok: false, error: 'bad_picks' }
  const tenantId = ctx.tenantId
  try {
    const r = await importChannelProducts({ tenantId, userId: ctx.userId, kind: 'shopify', remoteProductIds: ids, db: ctx.supabase })
    if (r.ok && r.report.linkedCount > 0) after(() => kickChannelOutbox(tenantId))
    revalidatePath('/inventory')
    revalidatePath(SHOPIFY_SETTINGS_PATH)
    return r
  } catch (e) {
    console.error('[shopify.import]', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}
