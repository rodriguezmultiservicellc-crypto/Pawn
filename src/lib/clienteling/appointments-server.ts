import 'server-only'

/**
 * Sales CRM calendar reads (patches/0327). customer_appointments and
 * customer_followups have RLS on with NO policy: read with the service role
 * ONLY after the caller holds 'clienteling.use' and the store's switch is on,
 * always filtered by tenant_id (rule 8). Whose rows a page may load is
 * decided by `calendarWho` BEFORE these run.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { addDaysIso } from '@/lib/pawn/math'
import { todayInTimezone, wallClockToUtc } from '@/lib/jurisdictions/rules'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { loadStaffOptions, namesOf, type StaffOption } from './server'
import { ruleVarsOf } from './auto-followups'
import { calendarRange, type AppointmentKind, type AppointmentStatus, type CalendarView } from './appointments'

export type AppointmentView = {
  id: string
  customer_id: string
  customer_name: string
  customer_phone: string | null
  assigned_to: string
  assigned_name: string
  starts_at: string
  ends_at: string
  kind: AppointmentKind
  title: string | null
  notes: string | null
  status: AppointmentStatus
  outcome: string | null
  reminder_result: string | null
}

export type CalendarFollowup = {
  id: string
  customer_id: string
  customer_name: string
  title: string
  due_on: string
  due_time: string | null
  assigned_to: string | null
  assigned_name: string | null
  rule_key: string | null
  rule_vars: Record<string, string> | null
}

const APPT_COLS = 'id, customer_id, assigned_to, starts_at, ends_at, kind, title, notes, status, outcome, reminder_result'

type ApptRaw = {
  id: string
  customer_id: string
  assigned_to: string
  starts_at: string
  ends_at: string
  kind: string
  title: string | null
  notes: string | null
  status: string
  outcome: string | null
  reminder_result: string | null
}

/** The store's timezone (rule 18). Throws when it cannot be read: never guess a day. */
export async function storeTimezone(tenantId: string): Promise<string> {
  const { data, error } = await createAdminClient().from('tenants').select('timezone').eq('id', tenantId).maybeSingle()
  if (error || !data?.timezone) throw new Error('calendar: the store timezone was not read')
  return data.timezone
}

async function customersById(tenantId: string, ids: ReadonlyArray<string>) {
  const out = new Map<string, { name: string; phone: string | null }>()
  for (const part of chunks([...new Set(ids)], 100)) {
    const { data, error } = await createAdminClient()
      .from('customers')
      .select('id, first_name, last_name, phone')
      .eq('tenant_id', tenantId)
      .in('id', part)
    if (error) throw new Error(`calendar customers: not read (${error.message})`)
    for (const c of data ?? []) out.set(c.id, { name: [c.first_name, c.last_name].filter(Boolean).join(' ') || '—', phone: c.phone })
  }
  return out
}

async function toViews(tenantId: string, rows: ReadonlyArray<ApptRaw>): Promise<AppointmentView[]> {
  if (rows.length === 0) return []
  const [customers, names] = await Promise.all([
    customersById(tenantId, rows.map((r) => r.customer_id)),
    namesOf([...new Set(rows.map((r) => r.assigned_to))]),
  ])
  return rows.map((r) => ({
    id: r.id,
    customer_id: r.customer_id,
    customer_name: customers.get(r.customer_id)?.name ?? '—',
    customer_phone: customers.get(r.customer_id)?.phone ?? null,
    assigned_to: r.assigned_to,
    assigned_name: names.get(r.assigned_to) ?? '—',
    starts_at: r.starts_at,
    ends_at: r.ends_at,
    kind: r.kind as AppointmentKind,
    title: r.title,
    notes: r.notes,
    status: r.status as AppointmentStatus,
    outcome: r.outcome,
    reminder_result: r.reminder_result,
  }))
}

export type Calendar = {
  view: CalendarView
  date: string
  from: string
  to: string
  today: string
  timezone: string
  who: 'all' | string
  appointments: AppointmentView[]
  followups: CalendarFollowup[]
  staff: StaffOption[]
}

/**
 * The calendar's appointments (cancelled ones left out) and open follow-ups
 * from `from` to `to` on the shop's days, for one person or everyone.
 */
export async function loadCalendar(args: {
  tenantId: string
  who: 'all' | string
  view: CalendarView
  date: string | null
}): Promise<Calendar> {
  const { tenantId, who, view } = args
  const timezone = await storeTimezone(tenantId)
  const today = todayInTimezone(timezone)
  const date = args.date ?? today
  const { from, to } = calendarRange(view, date)
  const fromIso = wallClockToUtc(from, '00:00', timezone)
  const toIso = wallClockToUtc(addDaysIso(to, 1), '00:00', timezone)
  const admin = createAdminClient()

  const [appts, fups, staff] = await Promise.all([
    allRows<ApptRaw>('calendar_appointments', (lo, hi) => {
      let q = admin
        .from('customer_appointments')
        .select(APPT_COLS)
        .eq('tenant_id', tenantId)
        .neq('status', 'cancelled')
        .gte('starts_at', fromIso)
        .lt('starts_at', toIso)
      if (who !== 'all') q = q.eq('assigned_to', who)
      return q.order('starts_at').order('id').range(lo, hi)
    }),
    allRows<{
      id: string
      customer_id: string
      title: string
      due_on: string
      due_time: string | null
      assigned_to: string | null
      rule_key: string | null
      rule_vars: unknown
    }>('calendar_followups', (lo, hi) => {
      let q = admin
        .from('customer_followups')
        .select('id, customer_id, title, due_on, due_time, assigned_to, rule_key, rule_vars')
        .eq('tenant_id', tenantId)
        .eq('status', 'open')
        .gte('due_on', from)
        .lte('due_on', to)
      if (who !== 'all') q = q.eq('assigned_to', who)
      return q.order('due_on').order('id').range(lo, hi)
    }),
    loadStaffOptions(tenantId),
  ])

  const [appointments, customers, names] = await Promise.all([
    toViews(tenantId, appts),
    customersById(tenantId, fups.map((f) => f.customer_id)),
    namesOf([...new Set(fups.map((f) => f.assigned_to).filter((x): x is string => !!x))]),
  ])
  return {
    view,
    date,
    from,
    to,
    today,
    timezone,
    who,
    appointments,
    followups: fups.map((f) => ({
      id: f.id,
      customer_id: f.customer_id,
      customer_name: customers.get(f.customer_id)?.name ?? '—',
      title: f.title,
      due_on: f.due_on,
      due_time: f.due_time ? f.due_time.slice(0, 5) : null,
      assigned_to: f.assigned_to,
      assigned_name: f.assigned_to ? names.get(f.assigned_to) ?? '—' : null,
      rule_key: f.rule_key,
      rule_vars: ruleVarsOf(f.rule_vars),
    })),
    staff,
  }
}

export type CustomerAppointments = { upcoming: AppointmentView[]; past: AppointmentView[]; timezone: string; staff: StaffOption[] }

/** A customer's scheduled appointments still ahead, and the latest 10 others. */
export async function loadCustomerAppointments(tenantId: string, customerId: string): Promise<CustomerAppointments> {
  const admin = createAdminClient()
  const [timezone, rows, staff] = await Promise.all([
    storeTimezone(tenantId),
    admin
      .from('customer_appointments')
      .select(APPT_COLS)
      .eq('tenant_id', tenantId)
      .eq('customer_id', customerId)
      .order('starts_at', { ascending: false })
      .limit(60),
    loadStaffOptions(tenantId),
  ])
  if (rows.error) throw new Error(`customer appointments: not read (${rows.error.message})`)
  const views = await toViews(tenantId, (rows.data ?? []) as ApptRaw[])
  const now = new Date().toISOString()
  const upcoming = views.filter((a) => a.status === 'scheduled' && a.ends_at >= now).reverse()
  const past = views.filter((a) => !(a.status === 'scheduled' && a.ends_at >= now)).slice(0, 10)
  return { upcoming, past, timezone, staff }
}

/** Settings → Sales CRM: is the day-before reminder on? null = could not be read. */
export async function loadAppointmentReminders(tenantId: string): Promise<boolean | null> {
  const { data, error } = await createAdminClient().from('settings').select('appointment_reminders').eq('tenant_id', tenantId).maybeSingle()
  if (error || !data) return null
  return data.appointment_reminders
}
