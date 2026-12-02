import 'server-only'

/**
 * Loads a shop's sales tax rates (patches/0094), state first, through the
 * caller's own client (RLS). Used by the New sale page (active rates, for
 * the breakdown under the Tax field) and Settings → Sales tax (all of them).
 */

import type { createClient } from '@/lib/supabase/server'
import { byTaxLevel, type TaxLevel, type TaxRate } from './sales-tax'

type Client = Awaited<ReturnType<typeof createClient>>

export async function loadTaxRates(
  supabase: Client,
  tenantId: string,
  opts: { activeOnly: boolean },
): Promise<TaxRate[]> {
  let q = supabase
    .from('tax_rates')
    .select('id, name, level, rate, item_cap, is_active')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
  if (opts.activeOnly) q = q.eq('is_active', true)
  const { data: rows, error } = await q
  // A failed read is not "this shop has no tax lines": the sale screen would
  // fall back to one flat rate and drop the per-item caps (rule 20).
  if (error) throw new Error(`tax_rates_failed: ${error.message}`)

  return byTaxLevel(
    (rows ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      level: r.level as TaxLevel,
      rate: Number(r.rate),
      item_cap: r.item_cap == null ? null : Number(r.item_cap),
      is_active: r.is_active,
    })),
  )
}
