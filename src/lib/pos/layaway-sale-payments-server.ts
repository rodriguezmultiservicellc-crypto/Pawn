/**
 * The payments of layaway SALES without the voided ones (patches/0164 voids
 * only the layaway's copy; see withoutVoidedLayawayPayments). Every screen
 * that lists a sale's payments goes through this — receipt, sale page, sale
 * history — so a voided layaway payment is never shown as money taken.
 *
 * Drawer cash does NOT use this: loadDrawerCash counts the original on its
 * day and the void as cash out on the void's day (rule 24).
 */

import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { withoutVoidedLayawayPayments } from './layaway-payment-void'

type SaleRow = { sale_id: string; amount: number; method: string; occurred_at: string }

export async function withoutVoidedLayawaySalePayments<T extends SaleRow>(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  rows: ReadonlyArray<T>,
): Promise<T[]> {
  const saleIds = [...new Set(rows.map((r) => r.sale_id))]
  if (saleIds.length === 0) return [...rows]
  const { data: lays, error } = await supabase
    .from('layaways')
    .select('id, sale_id')
    .eq('tenant_id', tenantId)
    .in('sale_id', saleIds)
  if (error) throw new Error(`layaways_lookup_failed: ${error.message}`)
  if (!lays?.length) return [...rows]

  const saleOfLayaway = new Map(lays.map((l) => [l.id, l.sale_id]))
  const { data: pays, error: payErr } = await supabase
    .from('layaway_payments')
    .select('id, layaway_id, amount, payment_method, occurred_at, reverses_payment_id')
    .eq('tenant_id', tenantId)
    .in('layaway_id', [...saleOfLayaway.keys()])
    .is('deleted_at', null)
  if (payErr) throw new Error(`layaway_payments_lookup_failed: ${payErr.message}`)
  // Only sales with a voided payment change.
  const voidedSales = new Set(
    (pays ?? []).filter((p) => p.reverses_payment_id).map((p) => saleOfLayaway.get(p.layaway_id)),
  )
  if (voidedSales.size === 0) return [...rows]

  const out: T[] = []
  for (const saleId of saleIds) {
    const mine = rows.filter((r) => r.sale_id === saleId)
    if (!voidedSales.has(saleId)) {
      out.push(...mine)
      continue
    }
    const layPays = (pays ?? [])
      .filter((p) => saleOfLayaway.get(p.layaway_id) === saleId)
      .map((p) => ({ ...p, amount: Number(p.amount), payment_method: String(p.payment_method) }))
    out.push(...withoutVoidedLayawayPayments(mine, layPays))
  }
  // Keep the caller's order.
  const kept = new Set(out)
  return rows.filter((r) => kept.has(r))
}
