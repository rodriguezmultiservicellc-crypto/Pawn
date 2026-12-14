'use server'

import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner, requirePermission } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import {
  refreshSpotPrices,
  type RefreshSummary,
} from '@/lib/spot-prices/refresh'
import {
  clearSpotPriceCache,
} from '@/lib/spot-prices/lookup'
import { clearMeltOverrideCache } from '@/lib/spot-prices/melt'
import { isValidPurityForMetal } from '@/lib/spot-prices/purity'
import { toMoney } from '@/lib/pawn/math'
import type {
  MetalPurity,
  MetalType,
  SpotPriceOverrideInsert,
} from '@/types/database-aliases'

export type SaveOverrideState = {
  ok?: boolean
  error?: string
}

const VALID_METALS: ReadonlyArray<MetalType> = [
  'gold',
  'silver',
  'platinum',
  'palladium',
]

const VALID_PURITIES: ReadonlyArray<MetalPurity> = [
  'pure_24k',
  '22k',
  '18k',
  '14k',
  '10k',
  'sterling_925',
  'platinum_950',
  'palladium_950',
  'fine',
]

/**
 * Save a per-tenant pay-rate override for one (metal, purity) combo.
 * Multiplier is parsed as a percentage from the form (UI displays
 * "85" / "100"); we divide by 100 before storage.
 */
export async function saveSpotOverrideAction(
  _prev: SaveOverrideState,
  formData: FormData,
): Promise<SaveOverrideState> {
  const ctx = await getCtx()
  if (!ctx) return { error: 'Not signed in.' }
  if (!ctx.tenantId) return { error: 'No active tenant.' }

  // The rates decide what a buy pays and what Sell metal charges (rule 56).
  await requirePermission(ctx.tenantId, 'inventory.spot_rates')

  const metalType = String(formData.get('metal_type') ?? '') as MetalType
  const purity = String(formData.get('purity') ?? '') as MetalPurity
  const pctRaw = String(formData.get('multiplier_pct') ?? '').trim()

  if (!VALID_METALS.includes(metalType)) {
    return { error: 'Invalid metal type.' }
  }
  if (!VALID_PURITIES.includes(purity) || !isValidPurityForMetal(metalType, purity)) {
    return { error: 'Invalid purity.' }
  }
  const pct = parseFloat(pctRaw)
  if (!isFinite(pct) || pct < 0 || pct > 200) {
    return { error: 'Multiplier must be between 0 and 200%.' }
  }
  const multiplier = toMoney(pct / 100)

  const admin = createAdminClient()
  const insert: SpotPriceOverrideInsert = {
    tenant_id: ctx.tenantId,
    metal_type: metalType,
    purity,
    multiplier: String(multiplier),
    updated_by: ctx.userId,
    updated_at: new Date().toISOString(),
  }

  // multiplier is NUMERIC — generated Insert type narrows to string,
  // but supabase-js round-trips number fine. Cast at the upsert boundary.
  const { error } = await admin
    .from('spot_price_overrides')
    .upsert([insert] as never, {
      onConflict: 'tenant_id,metal_type,purity',
    })

  if (error) {
    console.error('[spot-prices] override save failed', error.message)
    return { error: error.message }
  }

  await logAudit({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    action: 'spot_price_override_change',
    tableName: 'spot_price_overrides',
    recordId: ctx.tenantId, // no single row id pre-upsert; use tenant scope
    changes: {
      metal_type: metalType,
      purity,
      multiplier: String(multiplier),
    },
  })

  // Bust the in-process override cache so the next melt computation sees
  // the new multiplier without waiting for the 5-min TTL.
  clearMeltOverrideCache()

  revalidatePath('/inventory/spot-prices')
  revalidatePath('/inventory')
  return { ok: true }
}

/**
 * Save the SELL rate for one (metal, purity) — brief Phase 3. Blank clears
 * it (NULL = not configured; the counter then sells at spot and warns).
 * The upsert carries only sell_multiplier, so the pay rate on the same
 * row is never touched.
 */
export async function saveSpotSellRateAction(
  _prev: SaveOverrideState,
  formData: FormData,
): Promise<SaveOverrideState> {
  const ctx = await getCtx()
  if (!ctx) return { error: 'Not signed in.' }
  if (!ctx.tenantId) return { error: 'No active tenant.' }

  // The rates decide what a buy pays and what Sell metal charges (rule 56).
  await requirePermission(ctx.tenantId, 'inventory.spot_rates')

  const metalType = String(formData.get('metal_type') ?? '') as MetalType
  const purity = String(formData.get('purity') ?? '') as MetalPurity
  const pctRaw = String(formData.get('sell_multiplier_pct') ?? '').trim()

  if (!VALID_METALS.includes(metalType)) return { error: 'Invalid metal type.' }
  if (!VALID_PURITIES.includes(purity) || !isValidPurityForMetal(metalType, purity)) {
    return { error: 'Invalid purity.' }
  }

  let sellMultiplier: number | null = null
  if (pctRaw !== '') {
    const pct = parseFloat(pctRaw)
    if (!isFinite(pct) || pct < 0 || pct > 500) {
      return { error: 'Sell rate must be between 0 and 500%.' }
    }
    sellMultiplier = toMoney(pct / 100)
  }

  const admin = createAdminClient()
  const insert: SpotPriceOverrideInsert = {
    tenant_id: ctx.tenantId,
    metal_type: metalType,
    purity,
    sell_multiplier: sellMultiplier == null ? null : String(sellMultiplier),
    updated_by: ctx.userId,
    updated_at: new Date().toISOString(),
  }
  const { error } = await admin
    .from('spot_price_overrides')
    .upsert([insert] as never, { onConflict: 'tenant_id,metal_type,purity' })
  if (error) {
    console.error('[spot-prices] sell rate save failed', error.message)
    return { error: error.message }
  }

  await logAudit({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    action: 'spot_price_sell_rate_change',
    tableName: 'spot_price_overrides',
    recordId: ctx.tenantId,
    changes: {
      metal_type: metalType,
      purity,
      sell_multiplier: sellMultiplier == null ? null : String(sellMultiplier),
    },
  })

  revalidatePath('/inventory/spot-prices')
  revalidatePath('/buy/sell')
  return { ok: true }
}

export type DisplayPctState = { ok?: boolean; error?: 'invalid' | 'generic' }

/**
 * Dashboard live-metals display percent (patches/0083). DISPLAY ONLY — buy,
 * sell and melt math keep using the overrides above. Owners / chain admins
 * after the guard, with the service role: settings RLS sees direct membership
 * only, so a chain admin working in a branch changed no row (rule 53).
 */
export async function saveDashboardDisplayPctAction(
  _prev: DisplayPctState,
  formData: FormData,
): Promise<DisplayPctState> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { error: 'generic' }
  const { userId } = await requireOwner(ctx.tenantId)

  const pct = parseFloat(String(formData.get('display_pct') ?? '').trim())
  if (!Number.isFinite(pct) || pct <= 0 || pct > 200) return { error: 'invalid' }
  const fraction = Math.round(pct * 100) / 10000

  const { data, error } = await createAdminClient()
    .from('settings')
    .update({ dashboard_spot_display_pct: fraction })
    .eq('tenant_id', ctx.tenantId)
    .select('tenant_id')
    .maybeSingle()
  if (error || !data) {
    console.error('[spot-prices] display pct save failed', error?.message)
    return { error: 'generic' }
  }

  await logAudit({
    tenantId: ctx.tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: ctx.tenantId,
    changes: { dashboard_spot_display_pct: fraction },
  })

  revalidatePath('/dashboard')
  revalidatePath('/inventory/spot-prices')
  return { ok: true }
}

export type RefreshNowState = {
  summary?: RefreshSummary
  error?: string
}

/**
 * Manual "Refresh now" — 'inventory.spot_refresh' only.
 */
export async function refreshSpotPricesAction(
  _prev: RefreshNowState,
  _formData: FormData,
): Promise<RefreshNowState> {
  const ctx = await getCtx()
  if (!ctx) return { error: 'Not signed in.' }
  if (!ctx.tenantId) return { error: 'No active tenant.' }

  await requirePermission(ctx.tenantId, 'inventory.spot_refresh')

  const summary = await refreshSpotPrices({
    trigger: 'manual',
    userId: ctx.userId,
    tenantId: ctx.tenantId,
  })
  clearSpotPriceCache()

  // Audit-log against the tenant that triggered the refresh (operator
  // attribution). The cron-route version logs against tenant_id NULL.
  await logAudit({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    action: 'spot_price_refresh',
    tableName: 'spot_prices',
    recordId: summary.fetchLogId ?? ctx.tenantId,
    changes: {
      ok: summary.ok,
      source: summary.source,
      quotes: summary.quotes,
      attempted: summary.attempted,
      inserted: summary.inserted,
      error: summary.error ?? null,
      attempts: summary.attempts,
    },
  })

  revalidatePath('/inventory/spot-prices')
  revalidatePath('/inventory')
  return summary.ok ? { summary } : { summary, error: summary.error ?? 'Refresh failed.' }
}
