/**
 * The shop's payment types (patches/0196), read and written with the service
 * role AFTER the caller's guard: payment_types has RLS on with NO policy.
 *
 *   loadPaymentTypes  every counter screen (New sale, layaway payment,
 *                     repair pickup) — any staff member who may take money
 *   save / move       Settings > Payment types — 'settings.payment_types'
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { isPaymentTypeBase, type PaymentType } from './payment-types'

export async function loadPaymentTypes(tenantId: string, opts: { activeOnly: boolean }): Promise<PaymentType[]> {
  let q = createAdminClient()
    .from('payment_types')
    .select('id, name, base, ask_reference, is_active, position')
    .eq('tenant_id', tenantId)
    .order('position', { ascending: true })
    .order('name', { ascending: true })
  if (opts.activeOnly) q = q.eq('is_active', true)
  const { data, error } = await q
  if (error) {
    console.error('[payment-types] read failed', error.message)
    return []
  }
  return (data ?? [])
    .filter((r) => isPaymentTypeBase(r.base))
    .map((r) => ({
      id: r.id,
      name: r.name,
      base: r.base as PaymentType['base'],
      askReference: r.ask_reference,
      isActive: r.is_active,
      position: r.position,
    }))
}

/** Names of a shop's types by id, for showing payments (inactive ones too). */
export async function paymentTypeNames(tenantId: string): Promise<Map<string, string>> {
  const all = await loadPaymentTypes(tenantId, { activeOnly: false })
  return new Map(all.map((t) => [t.id, t.name]))
}
