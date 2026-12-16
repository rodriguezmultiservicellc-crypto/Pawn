'use server'

/**
 * Settings → Integrations → WooCommerce (patches/0283, rule 73).
 * Connect (or new keys for the same site) / test / disconnect: owner or
 * chain_admin of the active shop (a login + a bill — not a permission key,
 * like Shopify and Websites). Link existing products by SKU:
 * 'integrations.channels' (managers by default), the same key as publishing.
 */

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import {
  connectWoo,
  disconnectWoo,
  linkWooBySku,
  testWooConnection,
  type WooLinkReport,
} from '@/lib/channels/woocommerce/connect-server'
import { WOO_SETTINGS_PATH } from '@/lib/channels/woocommerce/config'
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

export async function connectWooAction(input: { site: string; key: string; secret: string }): Promise<{ ok: true; webhooks: 'ok' | 'failed' } | Fail> {
  const c = await ownerCtx()
  if (!c) return { ok: false, error: 'forbidden' }
  try {
    const r = await connectWoo({ tenantId: c.tenantId, userId: c.userId, site: input?.site, key: input?.key, secret: input?.secret })
    revalidatePath(WOO_SETTINGS_PATH)
    revalidatePath('/settings/integrations')
    return r
  } catch (e) {
    console.error('[woo.connect]', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}

export async function testWooAction(): Promise<{ ok: true; created: number; reactivated: number; failed: number } | Fail> {
  const c = await ownerCtx()
  if (!c) return { ok: false, error: 'forbidden' }
  try {
    const r = await testWooConnection(c.tenantId)
    revalidatePath(WOO_SETTINGS_PATH)
    return r
  } catch {
    return { ok: false, error: 'generic' }
  }
}

export async function disconnectWooAction(reason: string): Promise<{ ok: true; zeroed: number } | Fail> {
  const c = await ownerCtx()
  if (!c) return { ok: false, error: 'forbidden' }
  try {
    const r = await disconnectWoo({ tenantId: c.tenantId, userId: c.userId, reason: typeof reason === 'string' ? reason : '' })
    revalidatePath(WOO_SETTINGS_PATH)
    revalidatePath('/settings/integrations')
    return r.ok ? { ok: true, zeroed: r.zeroed } : r
  } catch {
    return { ok: false, error: 'generic' }
  }
}

export async function linkWooAction(): Promise<{ ok: true; report: WooLinkReport } | Fail> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'forbidden' }
  if (!ctx.can('integrations.channels')) return { ok: false, error: 'forbidden' }
  try {
    const r = await linkWooBySku({ tenantId: ctx.tenantId, userId: ctx.userId })
    revalidatePath(WOO_SETTINGS_PATH)
    return r
  } catch (e) {
    console.error('[woo.link]', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}

// ── Import products (rule 73; Eddy, 2026-12-16) ─────────────────────────
// 'integrations.channels', like Link by SKU. The pieces are written with the
// person's own sign-in; the import reads the picked products from the site
// again (never the browser's copy).

export async function previewWooImportAction(): Promise<{ ok: true; preview: ImportPreview } | Fail> {
  const ctx = await getCtx()
  if (!ctx?.tenantId || !ctx.can('integrations.channels')) return { ok: false, error: 'forbidden' }
  try {
    return await previewChannelImport({ tenantId: ctx.tenantId, kind: 'woocommerce' })
  } catch (e) {
    console.error('[woo.import.preview]', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}

export async function importWooProductsAction(picks: unknown): Promise<ImportResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId || !ctx.can('integrations.channels')) return { ok: false, error: 'forbidden' }
  const ids = cleanPicks('woocommerce', picks)
  if (!ids) return { ok: false, error: 'bad_picks' }
  const tenantId = ctx.tenantId
  try {
    const r = await importChannelProducts({ tenantId, userId: ctx.userId, kind: 'woocommerce', remoteProductIds: ids, db: ctx.supabase })
    if (r.ok && r.report.linkedCount > 0) after(() => kickChannelOutbox(tenantId))
    revalidatePath('/inventory')
    revalidatePath(WOO_SETTINGS_PATH)
    return r
  } catch (e) {
    console.error('[woo.import]', e instanceof Error ? e.message : e)
    return { ok: false, error: 'generic' }
  }
}
