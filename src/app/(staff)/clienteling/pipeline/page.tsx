import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { clientelingOn, loadStaffOptions, type StaffOption } from '@/lib/clienteling/server'
import { CLOSED_LIST_MAX, OPP_KINDS, pipelineFilter } from '@/lib/clienteling/opportunities'
import { loadClosedOpportunities, loadPipeline, type OpportunityView } from '@/lib/clienteling/opportunities-server'
import PipelineContent from './content'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * /clienteling/pipeline — open opportunities by stage, and the latest won /
 * lost (patches/0247; rule 68). The store's switch AND 'clienteling.use'.
 * Without 'clienteling.manage' a person sees their own and the ones nobody
 * has; `?who=all` is honored only with it. The address carries the view:
 * `?show=open|won|lost&who=mine|all&kind=<kind>` — every value is checked here.
 */
export default async function PipelinePage(props: { searchParams: SearchParams }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.use') || !(await clientelingOn(ctx.tenantId))) redirect('/dashboard')
  const canManage = ctx.can('clienteling.manage')
  const search = await props.searchParams
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '')
  const show = one(search.show) === 'won' || one(search.show) === 'lost' ? (one(search.show) as 'won' | 'lost') : 'open'
  const who = canManage && one(search.who) === 'all' ? 'all' : 'mine'
  const kind = (OPP_KINDS as ReadonlyArray<string>).includes(one(search.kind)) ? one(search.kind) : ''

  let rows: OpportunityView[]
  let staff: StaffOption[]
  /** The closed list stopped at CLOSED_LIST_MAX (before the kind filter): older ones are not shown. */
  let capped = false
  if (show === 'open') {
    const pipeline = await loadPipeline(ctx.tenantId)
    staff = pipeline.staff
    rows = pipelineFilter(pipeline.open, { who, kind, userId: ctx.userId, activeStaff: new Set(staff.map((s) => s.id)) })
  } else {
    const [closed, people] = await Promise.all([
      loadClosedOpportunities(ctx.tenantId, show, who === 'all' ? null : ctx.userId),
      loadStaffOptions(ctx.tenantId),
    ])
    staff = people
    capped = closed.length >= CLOSED_LIST_MAX
    rows = kind === '' ? closed : closed.filter((r) => r.kind === kind)
  }
  return (
    <PipelineContent rows={rows} staff={staff} userId={ctx.userId} canManage={canManage} show={show} who={who} kind={kind} capped={capped} />
  )
}
