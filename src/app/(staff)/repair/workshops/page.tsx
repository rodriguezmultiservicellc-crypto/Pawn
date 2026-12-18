import { loadOpenSendouts, loadOtherVendors, loadWorkshopMode, loadWorkshops, sendoutContext } from '@/lib/repair/sendout-server'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import WorkshopsContent from './content'

/** Repair → Workshops (patches/0331): what is at outside workshops now, the
 *  store's workshops, and its bench mode. 'repair.send_out'. */
export default async function WorkshopsPage() {
  const { ctx, tenantId, admin } = await sendoutContext()
  const [open, workshops, others, mode, rules] = await Promise.all([
    loadOpenSendouts(admin, tenantId),
    loadWorkshops(admin, tenantId),
    loadOtherVendors(admin, tenantId),
    loadWorkshopMode(admin, tenantId),
    loadTenantRules(ctx.supabase, tenantId),
  ])
  return (
    <WorkshopsContent
      open={open}
      workshops={workshops}
      otherVendors={others}
      mode={mode}
      today={todayInTimezone(rules.timezone)}
      canManage={ctx.can('repair.manage')}
    />
  )
}
