import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { getLatestSpotPrices } from '@/lib/spot-prices/lookup'
import { spotKey } from '@/lib/spot-prices/purity'
import type { RateMaps } from './math'
import { COUNTER_COMBOS_CLIENT } from '@/lib/bench/combos'

/** Every (metal, purity) the counter can price — mirrors refresh.ts PURITY_MAP. */
export const COUNTER_COMBOS = COUNTER_COMBOS_CLIENT

/**
 * Latest spot per gram + this tenant's pay and sell multipliers, flattened
 * into plain records a client component can hold. The forms do the live
 * two-way math from these; the server actions call this again at submit
 * time to freeze spot_per_gram / rate_multiplier on the ledger rows.
 */
export async function loadRateMaps(tenantId: string): Promise<RateMaps> {
  const [spotMap, { pay, sell }] = await Promise.all([
    getLatestSpotPrices(COUNTER_COMBOS),
    loadPayAndSellRates(tenantId),
  ])

  const spot: Record<string, number> = {}
  for (const [key, row] of spotMap.entries()) {
    if (row?.price_per_gram != null) {
      const n = Number(row.price_per_gram)
      if (Number.isFinite(n)) spot[key] = n
    }
  }

  return { spot, pay, sell }
}

/**
 * This tenant's pay and sell fractions of spot per (metal, purity) bucket
 * (spot_price_overrides, keyed by spotKey). A bucket with no row is absent —
 * the caller's default is 1.0 (100% of spot). Also feeds the dashboard metal
 * calculator, so it opens at the same rates a buy pays.
 */
export async function loadPayAndSellRates(
  tenantId: string,
): Promise<Pick<RateMaps, 'pay' | 'sell'>> {
  const admin = createAdminClient()
  const overridesRes = await admin
    .from('spot_price_overrides')
    .select('metal_type, purity, multiplier, sell_multiplier')
    .eq('tenant_id', tenantId)

  const pay: Record<string, number> = {}
  const sell: Record<string, number> = {}
  if (overridesRes.error) {
    console.error('[metal-counter] override load failed', overridesRes.error.message)
  }
  for (const r of overridesRes.data ?? []) {
    const key = spotKey(r.metal_type, r.purity)
    const m = Number(r.multiplier)
    if (Number.isFinite(m)) pay[key] = m
    if (r.sell_multiplier != null) {
      const s = Number(r.sell_multiplier)
      if (Number.isFinite(s)) sell[key] = s
    }
  }

  return { pay, sell }
}
