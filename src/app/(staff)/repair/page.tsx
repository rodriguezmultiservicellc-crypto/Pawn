import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { addDaysIso } from '@/lib/pawn/math'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import RepairContent, { type RepairListRow } from './content'
import { loadOpenSendoutsSafe } from '@/lib/repair/sendout-server'
import { countIncomingJobs, isPartnerWorkshop } from '@/lib/repair/partners-server'
import { customerSearchFilters } from '@/lib/customers/search'
import { containsPattern, mergeNewest } from '@/lib/search/merge'
import type {
  RepairStatus,
  ServiceType,
} from '@/types/database-aliases'

type SearchParams = Promise<{
  q?: string
  status?: string
  due?: string
  customer?: string
  serviceType?: string
  assignedTo?: string
  showAll?: string
  /** 'workshops' = the At workshops tab (patches/0331). */
  view?: string
}>

const NON_TERMINAL_STATUSES: ReadonlyArray<RepairStatus> = [
  'intake',
  'quoted',
  'awaiting_approval',
  // patches/0023 added 'assigned' (routed but not claimed) and 'tech_qa'
  // (final QA pass) — both belong in the active queue.
  'assigned',
  'in_progress',
  'needs_parts',
  'tech_qa',
  'ready',
]

export default async function RepairListPage(props: {
  searchParams: SearchParams
}) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  // Module gate.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_repair, timezone')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_repair) redirect('/dashboard')

  const params = await props.searchParams
  const q = (params.q ?? '').trim()
  const statusFilter = (params.status ?? 'active') as RepairStatus | 'all' | 'active'
  const dueWindow = (params.due ?? 'all') as
    | 'all'
    | 'overdue'
    | 'dueSoon7'
  const customerFilter = (params.customer ?? '').trim()
  const serviceTypeFilter = (params.serviceType ?? '') as ServiceType | ''
  const showAll = params.showAll === '1'

  // Tech inbox auto-filter: when a repair_tech opens the list and hasn't
  // explicitly asked for the full board, default to "my tickets" so the
  // first thing they see is the queue they're accountable for. Manager+
  // roles see everything by default — they're routing work, not doing it.
  let assignedToFilter = (params.assignedTo ?? '').trim()
  const isTech = ctx.tenantRole === 'repair_tech'
  if (isTech && !assignedToFilter && !showAll) {
    assignedToFilter = ctx.userId
  }
  // Who manages repairs sees the "Open board" button. Same permission the
  // /repair/board page enforces — keep the gate consistent.
  const isManager = ctx.can('repair.manage')

  // "Overdue" / "Due soon" count by the SHOP's calendar (rule 18), as the
  // ticket page does — the UTC date is already tomorrow after 7 PM Eastern.
  const today = todayInTimezone(tenant.timezone)
  const in7 = addDaysIso(today, 7)

  const tenantId: string = ctx.tenantId
  const TICKET_COLUMNS = `id, ticket_number, customer_id, service_type, title, promised_date, status,
       quote_amount, deposit_amount, balance_due, paid_amount,
       assigned_to, is_locked, created_at, updated_at, tracking_number`
  const CUSTOMER_COLUMNS = 'id, first_name, last_name, phone'
  type ListedCustomer = { id: string; first_name: string; last_name: string; phone: string | null }
  type ListedTicket = {
    id: string
    ticket_number: string | null
    customer_id: string
    service_type: ServiceType
    title: string
    promised_date: string | null
    status: RepairStatus
    quote_amount: number | string | null
    balance_due: number | string | null
    assigned_to: string | null
    is_locked: boolean
    created_at: string
    tracking_number: string | null
    customer: ListedCustomer | null
  }

  /** The list query with every filter but the search box applied. */
  const listQuery = (select: string) => {
    let query = ctx.supabase
      .from('repair_tickets')
      .select(select)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(200)

    if (statusFilter === 'active') {
      query = query.in('status', NON_TERMINAL_STATUSES)
    } else if (
      statusFilter === 'intake' ||
      statusFilter === 'quoted' ||
      statusFilter === 'awaiting_approval' ||
      statusFilter === 'assigned' ||
      statusFilter === 'in_progress' ||
      statusFilter === 'needs_parts' ||
      statusFilter === 'tech_qa' ||
      statusFilter === 'ready' ||
      statusFilter === 'picked_up' ||
      statusFilter === 'abandoned' ||
      statusFilter === 'voided'
    ) {
      query = query.eq('status', statusFilter)
    }

    if (dueWindow === 'overdue') {
      query = query.lt('promised_date', today).in('status', NON_TERMINAL_STATUSES)
    } else if (dueWindow === 'dueSoon7') {
      query = query.gte('promised_date', today).lte('promised_date', in7).in('status', NON_TERMINAL_STATUSES)
    }

    if (customerFilter) query = query.eq('customer_id', customerFilter)
    if (serviceTypeFilter) query = query.eq('service_type', serviceTypeFilter)
    if (assignedToFilter) query = query.eq('assigned_to', assignedToFilter)
    return query
  }

  // Search: ticket number, envelope number (patches/0188) or title, OR the customer (name / phone, one
  // filter per word). The customer is in another table, so these are two
  // queries, merged — as /pawn and the header search do. (Filtering the
  // customer name after a ticket / title query, the earlier behaviour,
  // could never find a customer.)
  let tickets: ListedTicket[]
  if (!q) {
    const { data } = await listQuery(`${TICKET_COLUMNS}, customer:customers(${CUSTOMER_COLUMNS})`)
    tickets = (data ?? []) as unknown as ListedTicket[]
  } else {
    const like = containsPattern(q)
    const nameFilters = customerSearchFilters(q, ['first_name', 'last_name', 'phone'])
    let byCustomer = listQuery(`${TICKET_COLUMNS}, customers!inner(${CUSTOMER_COLUMNS})`)
    for (const f of nameFilters) byCustomer = byCustomer.or(f, { referencedTable: 'customers' })
    const [byTicket, byName] = await Promise.all([
      listQuery(`${TICKET_COLUMNS}, customer:customers(${CUSTOMER_COLUMNS})`).or(
        `ticket_number.ilike.${like},tracking_number.ilike.${like},title.ilike.${like}`,
      ),
      nameFilters.length ? byCustomer : Promise.resolve({ data: [] }),
    ])
    tickets = mergeNewest(
      (byTicket.data ?? []) as unknown as ListedTicket[],
      ((byName.data ?? []) as unknown as Array<ListedTicket & { customers: ListedCustomer | null }>).map((t) => ({
        ...t,
        customer: t.customers,
      })),
    ).slice(0, 200)
  }

  const [
    { count: countActive },
    { count: countOverdue },
    { count: countDueSoon7 },
    { count: countReady },
    { count: countPickedUp },
    { count: countAbandoned },
    { count: countVoided },
  ] = await Promise.all([
    ctx.supabase
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .in('status', NON_TERMINAL_STATUSES),
    ctx.supabase
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .in('status', NON_TERMINAL_STATUSES)
      .lt('promised_date', today),
    ctx.supabase
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .in('status', NON_TERMINAL_STATUSES)
      .gte('promised_date', today)
      .lte('promised_date', in7),
    ctx.supabase
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'ready'),
    ctx.supabase
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'picked_up'),
    ctx.supabase
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'abandoned'),
    ctx.supabase
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'voided'),
  ])

  // Resolve assignee names from profiles in one batch.
  const assigneeIds = Array.from(
    new Set(
      (tickets ?? [])
        .map((t) => t.assigned_to)
        .filter((v): v is string => !!v),
    ),
  )
  let assigneeNames: Record<string, string> = {}
  if (assigneeIds.length > 0) {
    const { data: profiles } = await ctx.supabase
      .from('profiles')
      .select('id, full_name, email')
      .in('id', assigneeIds)
    assigneeNames = Object.fromEntries(
      (profiles ?? []).map((p) => [
        p.id,
        p.full_name?.trim() || p.email || p.id.slice(0, 8),
      ]),
    )
  }

  const rows: RepairListRow[] = tickets.map((t) => {
    const c = t.customer
    return {
      id: t.id,
      ticket_number: t.ticket_number ?? '',
      customer_id: t.customer_id,
      customer_name: c ? `${c.last_name}, ${c.first_name}` : '—',
      customer_phone: c?.phone ?? null,
      service_type: t.service_type,
      title: t.title,
      promised_date: t.promised_date,
      status: t.status,
      quote_amount: t.quote_amount == null ? null : Number(t.quote_amount),
      balance_due: t.balance_due == null ? null : Number(t.balance_due),
      assigned_to: t.assigned_to,
      assigned_to_name: t.assigned_to ? assigneeNames[t.assigned_to] ?? null : null,
      is_locked: t.is_locked,
      created_at: t.created_at,
      tracking_number: t.tracking_number,
    }
  })
  // Which tickets have a piece at an outside workshop (patches/0331): a tag
  // on the row. A failed read shows no tags (null), never wrong ones.
  const openSendouts = await loadOpenSendoutsSafe(ctx.tenantId)
  const atWorkshop = new Map((openSendouts ?? []).map((s) => [s.ticketId, s]))
  for (const r of rows) {
    const w = atWorkshop.get(r.id)
    if (w) r.at_workshop = { vendor: w.vendor, expectedBack: w.expectedBack }
  }
  // The At workshops tab: the envelopes out, for people who send repairs out.
  const canSendOut = ctx.can('repair.send_out')
  const view = canSendOut && params.view === 'workshops' ? 'workshops' : 'tickets'
  // A workshop for partner stores (patches/0334): a link to their jobs.
  const incomingJobs = (await isPartnerWorkshop(ctx.tenantId)) ? await countIncomingJobs(ctx.tenantId) : null

  return (
    <RepairContent
      rows={rows}
      query={q}
      statusFilter={statusFilter}
      dueWindow={dueWindow}
      customerFilter={customerFilter}
      serviceTypeFilter={serviceTypeFilter}
      assignedToFilter={assignedToFilter}
      counts={{
        active: countActive ?? 0,
        overdue: countOverdue ?? 0,
        dueSoon7: countDueSoon7 ?? 0,
        ready: countReady ?? 0,
        pickedUp: countPickedUp ?? 0,
        abandoned: countAbandoned ?? 0,
        voided: countVoided ?? 0,
      }}
      today={today}
      isManager={isManager}
      incomingJobs={incomingJobs}
      canSendSeveral={canSendOut}
      view={view}
      openSendouts={canSendOut ? openSendouts : []}
    />
  )
}
