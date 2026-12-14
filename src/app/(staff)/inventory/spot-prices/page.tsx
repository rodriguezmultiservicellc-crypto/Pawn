import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { requirePermission } from '@/lib/supabase/guards'
import {
  getLatestSpotPrices,
  getSpotFetchLog,
  getSpotFreshness,
  getSpotPriceHistory,
} from '@/lib/spot-prices/lookup'
import SpotPricesContent, {
  type SpotPriceCard,
  type SpotPriceHistoryPoint,
  type SpotPriceOverrideTuple,
} from './content'
import type {
  MetalPurity,
  MetalType,
  SpotPriceOverrideRow,
} from '@/types/database-aliases'

export const dynamic = 'force-dynamic'

/** Combos surfaced in the grid + override controls. Mirrors the PURITY_MAP
 *  in src/lib/spot-prices/refresh.ts. */
const COMBOS: ReadonlyArray<{ metalType: MetalType; purity: MetalPurity }> = [
  { metalType: 'gold', purity: 'pure_24k' },
  { metalType: 'gold', purity: '22k' },
  { metalType: 'gold', purity: '18k' },
  { metalType: 'gold', purity: '14k' },
  { metalType: 'gold', purity: '10k' },
  { metalType: 'silver', purity: 'fine' },
  { metalType: 'silver', purity: 'sterling_925' },
  { metalType: 'platinum', purity: 'platinum_950' },
  { metalType: 'palladium', purity: 'palladium_950' },
]

export default async function SpotPricesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  // Page is gated on has_pawn || has_retail (most shops want it whether
  // they pawn or just buy/sell). Repair-only shops without retail or pawn
  // hide the page entirely.
  const { data: tenantRow } = await ctx.supabase
    .from('tenants')
    .select('has_pawn, has_retail')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenantRow || (!tenantRow.has_pawn && !tenantRow.has_retail)) {
    redirect('/inventory')
  }
  // Whose role may open the page (System tools, catalog 4).
  await requirePermission(ctx.tenantId, 'tools.spot_prices')

  const [latestMap, history, overrideRows, freshness, fetchLog] = await Promise.all([
    getLatestSpotPrices(COMBOS),
    getSpotPriceHistory({ windowHours: 24 }),
    loadOverrides(ctx.tenantId),
    getSpotFreshness(),
    getSpotFetchLog(20),
  ])

  const overridesByKey = new Map<string, string>()
  const sellByKey = new Map<string, string | null>()
  for (const r of overrideRows) {
    overridesByKey.set(`${r.metal_type}::${r.purity}`, r.multiplier)
    sellByKey.set(`${r.metal_type}::${r.purity}`, r.sell_multiplier)
  }

  const cards: SpotPriceCard[] = COMBOS.map(({ metalType, purity }) => {
    const key = `${metalType}::${purity}`
    const row = latestMap.get(key) ?? null
    return {
      metal_type: metalType,
      purity,
      price_per_gram: row?.price_per_gram ?? null,
      price_per_troy_oz: row?.price_per_troy_oz ?? null,
      currency: row?.currency ?? 'USD',
      source: row?.source ?? null,
      fetched_at: row?.fetched_at ?? null,
      multiplier: overridesByKey.get(key) ?? '1.0000',
      sell_multiplier: sellByKey.get(key) ?? null,
    }
  })

  const historyPoints: SpotPriceHistoryPoint[] = history.map((r) => ({
    metal_type: r.metal_type,
    purity: r.purity,
    fetched_at: r.fetched_at,
    price_per_gram: r.price_per_gram,
  }))

  const overrideTuples: SpotPriceOverrideTuple[] = COMBOS.map(
    ({ metalType, purity }) => ({
      metal_type: metalType,
      purity,
      multiplier: overridesByKey.get(`${metalType}::${purity}`) ?? '1.0000',
      sell_multiplier: sellByKey.get(`${metalType}::${purity}`) ?? null,
    }),
  )

  // 'inventory.spot_refresh' can hit "Refresh now". Anyone else sees the
  // read-only page.
  const canRefresh = ctx.can('inventory.spot_refresh')
  // Changing the shop's pay / sell rates is its own permission.
  const canEditRates = ctx.can('inventory.spot_rates')

  // Dashboard strip display percent (0083) — owners / chain admins edit it.
  const canEditDisplay = ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin'
  // settings is owner-only under RLS (rule 53): service role — the proxy and
  // the staff layout checked this person is staff at ctx.tenantId.
  const { data: displayRow } = await createAdminClient()
    .from('settings')
    .select('dashboard_spot_display_pct')
    .eq('tenant_id', ctx.tenantId)
    .maybeSingle()
  const displayPct = Number(displayRow?.dashboard_spot_display_pct ?? 1) || 1

  return (
    <SpotPricesContent
      displayPct={displayPct}
      canEditDisplay={canEditDisplay}
      cards={cards}
      history={historyPoints}
      overrides={overrideTuples}
      canRefresh={canRefresh}
      canEditRates={canEditRates}
      freshness={freshness}
      fetchLog={fetchLog}
    />
  )
}

async function loadOverrides(tenantId: string): Promise<SpotPriceOverrideRow[]> {
  // Use the admin client because the spot_price_overrides RLS policy reads
  // through my_is_staff(tenant_id), and the user-scoped client could be
  // hit by a chain_admin viewing a child shop. Easier to admin-load with
  // an explicit tenant_id filter than fight the RLS join.
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('spot_price_overrides')
    .select(
      'id, tenant_id, metal_type, purity, multiplier, sell_multiplier, updated_by, updated_at, created_at',
    )
    .eq('tenant_id', tenantId)
  if (error) {
    console.error('[spot-prices] override load failed', error.message)
    return []
  }
  // multiplier is NUMERIC: generated types narrow to string; runtime
  // returns number. Hand-rolled SpotPriceOverrideRow uses number.
  return (data ?? []) as unknown as SpotPriceOverrideRow[]
}
