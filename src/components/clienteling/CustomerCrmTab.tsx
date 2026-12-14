import { loadCustomerCrm, loadStaffOptions } from '@/lib/clienteling/server'
import { RecordNotes } from '@/components/notes/RecordNotes'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { CustomerCrmPanel } from './CustomerCrmPanel'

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
  timeZone,
}: {
  tenantId: string
  customerId: string
  userId: string
  /** The viewer's permission check at this shop: pass ctx.can. */
  can: (key: PermissionKey) => boolean
  birthday: string | null
  timeZone: string
}) {
  const [crm, staff] = await Promise.all([loadCustomerCrm(tenantId, customerId), loadStaffOptions(tenantId)])
  return (
    <CustomerCrmPanel
      customerId={customerId}
      userId={userId}
      canManage={can('clienteling.manage')}
      crm={crm}
      staff={staff}
      birthday={birthday}
      timeZone={timeZone}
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
