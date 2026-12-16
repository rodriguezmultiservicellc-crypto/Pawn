import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

/**
 * Is this sale still Lightspeed's (rule 40)? An imported sale is voided or
 * returned in Lightspeed and reaches Sol Jewelry Suite with the next import — EXCEPT
 * an open layaway that moved here (patches/0148): it has a layaway plan in
 * Sol Jewelry Suite and lives here like any other.
 */
export async function isLightspeedOwned(
  supabase: SupabaseClient<Database>,
  sale: { id: string; tenant_id: string; legacy_ref: string | null },
): Promise<boolean> {
  if (!sale.legacy_ref) return false
  const { data } = await supabase
    .from('layaways')
    .select('id')
    .eq('sale_id', sale.id)
    .eq('tenant_id', sale.tenant_id)
    .is('deleted_at', null)
    .maybeSingle()
  return !data
}
