import { loadCustomerCrm, loadStaffOptions, type CustomerCrm, type StaffOption } from '@/lib/clienteling/server'
import { RecordNotes } from '@/components/notes/RecordNotes'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { loadCustomerFollowups, type CustomerFollowups } from '@/lib/clienteling/followups-server'
import { CustomerCrmPanel, CustomerCrmUnavailable } from './CustomerCrmPanel'
import { CustomerFollowupsCard } from './CustomerFollowupsCard'

/**
 * The customer page's Sales CRM tab (patches/0241). The page already checked
 * the store has the CRM on and the viewer holds 'clienteling.use'; this loads
 * the tab's data with the service role (its tables have no policy).
 */
export async function CustomerCrmTab({
  tenantId,
  customerId,
  userId,
  can,
  birthday,
}: {
  tenantId: string
  customerId: string
  userId: string
  /** The viewer's permission check at this shop: pass ctx.can. */
  can: (key: PermissionKey) => boolean
  birthday: string | null
}) {
  // A failed read shows a line on the tab; it never takes the customer page down.
  let loaded: { crm: CustomerCrm; staff: StaffOption[]; followups: CustomerFollowups } | null = null
  try {
    const [crm, staff, followups] = await Promise.all([
      loadCustomerCrm(tenantId, customerId),
      loadStaffOptions(tenantId),
      loadCustomerFollowups(tenantId, customerId),
    ])
    loaded = { crm, staff, followups }
  } catch (e) {
    console.error('[clienteling] tab not loaded', e instanceof Error ? e.message : e)
  }
  if (!loaded) return <CustomerCrmUnavailable />
  const { crm, staff, followups } = loaded
  return (
    <CustomerCrmPanel
      customerId={customerId}
      userId={userId}
      canManage={can('clienteling.manage')}
      crm={crm}
      staff={staff}
      birthday={birthday}
      followups={
        <CustomerFollowupsCard
          customerId={customerId}
          userId={userId}
          canManage={can('clienteling.manage')}
          customerSalesperson={crm.salesperson?.id ?? null}
          doNotContact={crm.preferences.no_followups}
          data={followups}
        />
      }
      notes={
        <RecordNotes
          tenantId={tenantId}
          kind="customer"
          recordId={customerId}
          userId={userId}
          can={can}
          alsoRecordIds={crm.mergedIds}
        />
      }
    />
  )
}
