import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

/**
 * The custom-field labels this store already used, most used first
 * (`inventory_custom_field_labels`, patches/0285) — the suggestions under
 * "Add field". Read with the person's own client (RLS). A failed read only
 * loses the suggestions: never an error on the form.
 */
export async function loadCustomFieldLabels(
  supabase: SupabaseClient<Database>,
  tenantId: string,
): Promise<string[]> {
  const { data, error } = await supabase.rpc('inventory_custom_field_labels', { p_tenant: tenantId })
  if (error) {
    console.error('[inventory.custom_fields] labels read failed', error.message)
    return []
  }
  return (data ?? []).map((r) => r.label).filter((l): l is string => !!l)
}
