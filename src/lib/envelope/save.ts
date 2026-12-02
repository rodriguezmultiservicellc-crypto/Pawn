import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

/**
 * Writes the envelope number (patches/0181, 0188) on a layaway that was JUST
 * created by `layaway_create` (counter) or `live_order_to_layaway` (live
 * sale). It is the shop's own label, not money, so it is set right after that
 * transaction; a failure leaves the layaway as created and the clerk adds the
 * number on its page. Returns the number written, or null.
 */
export async function setNewLayawayEnvelope(args: {
  supabase: SupabaseClient<Database>
  tenantId: string
  layawayId: string
  userId: string
  envelope: string
}): Promise<string | null> {
  const { error } = await args.supabase
    .from('layaways')
    .update({ tracking_number: args.envelope, updated_by: args.userId })
    .eq('id', args.layawayId)
    .eq('tenant_id', args.tenantId)
  if (error) {
    console.error('[layaway.create] envelope number not saved', error.message)
    return null
  }
  return args.envelope
}
