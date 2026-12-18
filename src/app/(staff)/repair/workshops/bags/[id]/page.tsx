import { notFound } from 'next/navigation'
import { loadBag, loadBagSendouts, sendoutContext } from '@/lib/repair/sendout-server'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import BagContent from './content'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One bag (patches/0333): its send-outs, each received back here. 'repair.send_out'. */
export default async function BagPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const { id } = await props.params
  const { new: justMade } = await props.searchParams
  if (!UUID.test(id)) notFound()
  const { ctx, tenantId, admin } = await sendoutContext()
  const [bag, sendouts, rules] = await Promise.all([
    loadBag(admin, tenantId, id),
    loadBagSendouts(admin, tenantId, id),
    loadTenantRules(ctx.supabase, tenantId),
  ])
  if (!bag) notFound()
  return (
    <BagContent
      bag={bag}
      sendouts={sendouts}
      tenantId={tenantId}
      today={todayInTimezone(rules.timezone)}
      canManage={ctx.can('repair.manage')}
      justMade={justMade === '1'}
    />
  )
}
