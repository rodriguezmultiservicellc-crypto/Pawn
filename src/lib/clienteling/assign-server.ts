import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { hasPermission } from '@/lib/supabase/guards'
import { autoAssignVerdict, type AutoHow } from './model'

/**
 * A customer with no salesperson gets the clerk who just rang their sale,
 * layaway or custom quote (Eddy, 2026-12-14). Called AFTER the record is
 * written, by the three places that write one. It NEVER throws and never
 * fails the sale: the record is already on file.
 *
 * `userId` is the person signed in (hasPermission asks about them); a phone
 * locked to quick intake holds no CRM permission, so it never gets a customer.
 */
export async function autoAssignSalesperson(args: {
  tenantId: string
  customerId: string | null | undefined
  userId: string
  how: AutoHow
}): Promise<void> {
  try {
    if (!args.customerId) return
    const admin = createAdminClient()
    const [tenant, customer] = await Promise.all([
      admin.from('tenants').select('has_clienteling').eq('id', args.tenantId).maybeSingle(),
      admin.from('customers').select('salesperson_id').eq('id', args.customerId).eq('tenant_id', args.tenantId).maybeSingle(),
    ])
    if (tenant.error || customer.error || !customer.data) return
    const moduleOn = tenant.data?.has_clienteling === true
    const verdict = autoAssignVerdict({
      moduleOn,
      customerId: args.customerId,
      hasSalesperson: customer.data.salesperson_id !== null,
      imported: false, // the counter never rings an imported record
      canUse: moduleOn ? await hasPermission(args.tenantId, 'clienteling.use') : false,
    })
    if (!verdict.assign) return

    // p_only_if_unassigned: if another clerk got there first, nothing changes.
    const { error } = await admin.rpc('customer_salesperson_set', {
      p_tenant: args.tenantId,
      p_customer: args.customerId,
      p_to: args.userId,
      p_how: args.how,
      p_by: args.userId,
      p_reason: null as unknown as string,
      p_only_if_unassigned: true,
    })
    if (error) console.error('[clienteling] auto-assign', error.message)
  } catch (e) {
    console.error('[clienteling] auto-assign', e instanceof Error ? e.message : e)
  }
}
