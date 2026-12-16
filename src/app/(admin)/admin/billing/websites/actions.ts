'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { logPlatformAudit } from '@/lib/audit'
import {
  moveAddonSubscribers,
  platformStripeReady,
  saveAddonPrice,
  syncShopAddons,
  type SaveAddonPriceResult,
} from '@/lib/saas/addons-server'
import { refreshStyleCatalog } from '@/lib/storefront/style-catalog-server'

/**
 * Admin > Websites billing (/admin/billing/websites). Superadmin only —
 * `requireSuperAdmin()` FIRST in every action, the service role after it.
 * Prices and "Move subscribers" call Stripe (the platform account); the comp
 * switch goes through `tenant_website_comp_set()` ONLY (it audits itself),
 * then the shop's add-on items follow through `syncShopAddons`.
 */

const PATH = '/admin/billing/websites'

/** Save one monthly price ('website' or 'style:<slug>'); blank = 0 = free / included. */
export async function saveAddonPriceAction(code: string, amountText: string): Promise<SaveAddonPriceResult> {
  const { userId } = await requireSuperAdmin()
  if (typeof code !== 'string' || typeof amountText !== 'string' || amountText.length > 40) {
    return { ok: false, error: 'amount_invalid' }
  }
  const r = await saveAddonPrice({ code, amountText, actorId: userId })
  if (r.ok) revalidatePath(PATH)
  return r
}

export type MoveResult = { ok: true; checked: number; applied: number; failed: number; notReady: number } | { ok: false; error: 'failed' | 'stripe_not_set_up' }

/** Every subscriber's add-on items move to the current Prices, from the next bill. */
export async function moveAddonSubscribersAction(): Promise<MoveResult> {
  const { userId } = await requireSuperAdmin()
  if (!platformStripeReady()) return { ok: false, error: 'stripe_not_set_up' }
  try {
    const r = await moveAddonSubscribers(userId)
    await logPlatformAudit({ userId, action: 'website_addon_move', tableName: 'tenant_addon_items', changes: { ...r } })
    revalidatePath(PATH)
    return { ok: true, ...r }
  } catch (e) {
    console.error('[admin.websites] move', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}

export type RefreshResult =
  | { ok: true; status: 'not_configured' | 'not_modified' | 'applied'; version?: string; added?: number; removed?: number }
  | { ok: false; error: string }

/** "Refresh now": read Tocoloro's style catalog. A failed read changes nothing but the last error. */
export async function refreshStyleCatalogAction(): Promise<RefreshResult> {
  const { userId } = await requireSuperAdmin()
  const r = await refreshStyleCatalog()
  await logPlatformAudit({
    userId,
    action: 'website_style_catalog_refresh',
    tableName: 'storefront_style_catalog',
    changes: { ...r },
  })
  revalidatePath(PATH)
  if (r.status === 'failed') return { ok: false, error: r.error }
  if (r.status === 'applied') {
    return {
      ok: true,
      status: 'applied',
      version: r.version,
      added: r.diff.addedStyles.length + r.diff.addedColors.length,
      removed: r.diff.removedStyles.length + r.diff.removedColors.length,
    }
  }
  return { ok: true, status: r.status, version: r.status === 'not_modified' ? r.version : undefined }
}

const compSchema = z.object({
  tenantId: z.uuid(),
  comp: z.boolean(),
  reason: z.string().trim().min(3).max(500),
})

export type CompResult =
  | {
      ok: true
      changed: boolean
      /** stripe_not_set_up = Sol's own Stripe key is not set: the comp was saved, Stripe was not touched. */
      billing: 'no_subscription' | 'unchanged' | 'applied' | 'not_ready' | 'failed' | 'stripe_not_set_up' | null
    }
  | { ok: false; error: 'invalid' | 'not_found' | 'failed' }

/**
 * Websites complimentary for one store, on or off, with a reason. Only
 * `tenant_website_comp_set()` writes it (audited there; turning it on lifts a
 * billing suspension). Then Stripe follows: on = the store's add-on items come
 * off; off = they go on from the next bill when its subscription allows it.
 */
export async function setWebsiteCompAction(tenantId: string, comp: boolean, reason: string): Promise<CompResult> {
  const { admin, userId } = await requireSuperAdmin()
  const parsed = compSchema.safeParse({ tenantId, comp, reason })
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const { data, error } = await admin.rpc('tenant_website_comp_set', {
    p_tenant: parsed.data.tenantId,
    p_comp: parsed.data.comp,
    p_reason: parsed.data.reason,
    p_actor: userId,
  })
  if (error) {
    console.error('[admin.websites] comp', error.message)
    return { ok: false, error: error.message.includes('tenant_not_found') ? 'not_found' : 'failed' }
  }
  if (!data) return { ok: true, changed: false, billing: null }
  // The comp itself is Sol's decision (database only); without Sol's own
  // Stripe key the store's items are not touched — said on screen.
  if (!platformStripeReady()) {
    revalidatePath(PATH)
    return { ok: true, changed: true, billing: 'stripe_not_set_up' }
  }
  const sync = await syncShopAddons(parsed.data.tenantId, { actorId: userId, reason: parsed.data.comp ? 'comp_on' : 'comp_off' })
  revalidatePath(PATH)
  return { ok: true, changed: true, billing: sync.status }
}
