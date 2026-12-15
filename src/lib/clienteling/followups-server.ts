import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { loadStaffOptions, namesOf, type StaffOption } from './server'
import { openOpportunityFacts } from './opportunities-server'
import { ruleVarsOf } from './auto-followups'
import { ownerTotals, type OwnerTotal } from './opportunities'
import {
  myDayBuckets,
  teamSummary,
  type Buckets,
  type FollowupAction,
  type FollowupStatus,
  type TeamLine,
} from './followups'

/**
 * Follow-up reads (patches/0243). customer_followups has RLS on and NO
 * policy: every function here uses the service role and is called ONLY after
 * the caller checked 'clienteling.use' and that the store has the CRM on.
 * A store's OPEN follow-ups are read whole (paged past 1,000, rule 22) and
 * bucketed in memory by the pure rules in ./followups.
 */

export type FollowupView = {
  id: string
  customer_id: string
  customer_name: string
  customer_phone: string | null
  action: FollowupAction
  title: string
  note: string | null
  due_on: string
  /** 'HH:MM' on the shop's clock, or null. */
  due_time: string | null
  assigned_to: string | null
  assigned_name: string | null
  status: FollowupStatus
  outcome: string | null
  closed_at: string | null
  /** The opportunity this follow-up is about, when it was made for one. */
  opportunity_id: string | null
  opportunity_title: string | null
  /** Set on a follow-up the program made (patches/0251): its title is drawn from rule_vars. */
  rule_key: string | null
  rule_vars: Record<string, string> | null
}

type Raw = {
  id: string
  customer_id: string
  action: string
  title: string
  note: string | null
  due_on: string
  due_time: string | null
  assigned_to: string | null
  status: string
  outcome: string | null
  closed_at: string | null
  opportunity_id: string | null
  rule_key: string | null
  rule_vars: unknown
}

const COLS = 'id, customer_id, action, title, note, due_on, due_time, assigned_to, status, outcome, closed_at, opportunity_id, rule_key, rule_vars'

/** The SHOP's day (rule 18). Throws when the store's timezone cannot be read: never guess a day. */
export async function shopToday(tenantId: string): Promise<string> {
  const { data, error } = await createAdminClient().from('tenants').select('timezone').eq('id', tenantId).maybeSingle()
  if (error || !data?.timezone) throw new Error(`clienteling today: the store's timezone was not read`)
  return todayInTimezone(data.timezone)
}

async function openFollowups(tenantId: string): Promise<Raw[]> {
  return allRows<Raw>('clienteling_followups', (lo, hi) =>
    createAdminClient()
      .from('customer_followups')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .eq('status', 'open')
      .order('due_on')
      .order('id')
      .range(lo, hi),
  )
}

/** Adds the customer's name and phone and the assignee's name. */
async function withPeople(tenantId: string, rows: ReadonlyArray<Raw>): Promise<FollowupView[]> {
  if (rows.length === 0) return []
  const admin = createAdminClient()
  const customers = new Map<string, { name: string; phone: string | null }>()
  for (const part of chunks([...new Set(rows.map((r) => r.customer_id))], 100)) {
    const { data, error } = await admin
      .from('customers')
      .select('id, first_name, last_name, phone')
      .eq('tenant_id', tenantId)
      .in('id', part)
    if (error) throw new Error(`clienteling customers: not read (${error.message})`)
    for (const c of data ?? []) {
      customers.set(c.id, { name: [c.first_name, c.last_name].filter(Boolean).join(' ') || '—', phone: c.phone })
    }
  }
  const titles = new Map<string, string>()
  for (const part of chunks([...new Set(rows.map((r) => r.opportunity_id).filter((x): x is string => !!x))], 100)) {
    const { data, error } = await admin.from('customer_opportunities').select('id, title').eq('tenant_id', tenantId).in('id', part)
    if (error) throw new Error(`clienteling opportunities: titles not read (${error.message})`)
    for (const o of data ?? []) titles.set(o.id, o.title)
  }
  const names = await namesOf([...new Set(rows.map((r) => r.assigned_to).filter((x): x is string => !!x))])
  return rows.map((r) => ({
    id: r.id,
    customer_id: r.customer_id,
    customer_name: customers.get(r.customer_id)?.name ?? '—',
    customer_phone: customers.get(r.customer_id)?.phone ?? null,
    action: r.action as FollowupAction,
    title: r.title,
    note: r.note,
    due_on: r.due_on,
    due_time: r.due_time ? r.due_time.slice(0, 5) : null,
    assigned_to: r.assigned_to,
    assigned_name: r.assigned_to ? names.get(r.assigned_to) ?? '—' : null,
    status: r.status as FollowupStatus,
    outcome: r.outcome,
    closed_at: r.closed_at,
    opportunity_id: r.opportunity_id,
    opportunity_title: r.opportunity_id ? titles.get(r.opportunity_id) ?? null : null,
    rule_key: r.rule_key,
    rule_vars: ruleVarsOf(r.rule_vars),
  }))
}

export type MyDay = { today: string; buckets: Buckets<FollowupView>; staff: StaffOption[] }

/** The salesperson's start of day: their open follow-ups by day, plus the ones nobody has. */
export async function loadMyDay(tenantId: string, userId: string): Promise<MyDay> {
  const [today, staff, open] = await Promise.all([shopToday(tenantId), loadStaffOptions(tenantId), openFollowups(tenantId)])
  const activeStaff = new Set(staff.map((s) => s.id))
  const raw = myDayBuckets(open, { userId, today, activeStaff })
  const [overdue, due, comingUp, unassigned] = await Promise.all([
    withPeople(tenantId, raw.overdue),
    withPeople(tenantId, raw.today),
    withPeople(tenantId, raw.comingUp),
    withPeople(tenantId, raw.unassigned),
  ])
  return { today, buckets: { overdue, today: due, comingUp, unassigned }, staff }
}

/** For the dashboard's line: my follow-ups due today or overdue. A failed read answers 0. */
export async function myOpenCount(tenantId: string, userId: string): Promise<number> {
  try {
    const today = await shopToday(tenantId)
    const { count, error } = await createAdminClient()
      .from('customer_followups')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'open')
      .eq('assigned_to', userId)
      .lte('due_on', today)
    if (error) throw new Error(error.message)
    return count ?? 0
  } catch (e) {
    console.error('[clienteling] my open count', e instanceof Error ? e.message : e)
    return 0
  }
}

export type CustomerFollowups = { today: string; open: FollowupView[]; recent: FollowupView[]; staff: StaffOption[] }

/** One customer's follow-ups: every open one (anyone's) and the last ten finished. */
export async function loadCustomerFollowups(tenantId: string, customerId: string): Promise<CustomerFollowups> {
  const admin = createAdminClient()
  const [today, staff, open, recent] = await Promise.all([
    shopToday(tenantId),
    loadStaffOptions(tenantId),
    admin.from('customer_followups').select(COLS).eq('tenant_id', tenantId).eq('customer_id', customerId).eq('status', 'open').order('due_on').order('id'),
    admin.from('customer_followups').select(COLS).eq('tenant_id', tenantId).eq('customer_id', customerId).neq('status', 'open').order('closed_at', { ascending: false }).limit(10),
  ])
  if (open.error || recent.error) throw new Error(`clienteling follow-ups: not read (${(open.error ?? recent.error)!.message})`)
  return {
    today,
    staff,
    open: await withPeople(tenantId, (open.data ?? []) as Raw[]),
    recent: await withPeople(tenantId, (recent.data ?? []) as Raw[]),
  }
}

export type Team = {
  today: string
  lines: TeamLine[]
  left: { id: string; name: string; customers: number; open: number }[]
  unassignedCount: number
  unassigned: FollowupView[]
  staff: StaffOption[]
  /** Open opportunities per person id (people who left included), and the ones nobody has. */
  opportunities: Record<string, OwnerTotal>
  opportunitiesNobody: OwnerTotal
}

/** The manager's page: each person's customers and open follow-ups, and what nobody has. */
export async function loadTeam(tenantId: string): Promise<Team> {
  const [today, staff, open, owners, facts] = await Promise.all([
    shopToday(tenantId),
    loadStaffOptions(tenantId),
    openFollowups(tenantId),
    allRows<{ salesperson_id: string }>('clienteling_customers_by_person', (lo, hi) =>
      createAdminClient()
        .from('customers')
        .select('salesperson_id')
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .not('salesperson_id', 'is', null)
        .order('id')
        .range(lo, hi),
    ),
    openOpportunityFacts(tenantId),
  ])
  const customerCounts = new Map<string, number>()
  for (const c of owners) customerCounts.set(c.salesperson_id, (customerCounts.get(c.salesperson_id) ?? 0) + 1)
  const summary = teamSummary({ staff, customerCounts, followups: open, today })
  const totals = ownerTotals(facts)
  const activeStaff = new Set(staff.map((s) => s.id))
  // "No longer on the sales team" also lists a person who holds ONLY open opportunities.
  const leftIds = new Set(summary.left.map((l) => l.id))
  const extraLeft = [...totals.byOwner.keys()].filter((id) => !activeStaff.has(id) && !leftIds.has(id)).sort()
  const left = [...summary.left, ...extraLeft.map((id) => ({ id, customers: 0, open: 0 }))]
  const leftNames = await namesOf(left.map((l) => l.id))
  const nobody = open.filter((f) => f.assigned_to === null || !activeStaff.has(f.assigned_to)).slice(0, 100)
  return {
    today,
    lines: summary.lines,
    left: left.map((l) => ({ ...l, name: leftNames.get(l.id) ?? '—' })),
    unassignedCount: summary.unassigned,
    unassigned: await withPeople(tenantId, nobody),
    staff,
    opportunities: Object.fromEntries(totals.byOwner),
    opportunitiesNobody: totals.nobody,
  }
}
