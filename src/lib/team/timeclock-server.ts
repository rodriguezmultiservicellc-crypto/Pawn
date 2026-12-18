import 'server-only'

/**
 * Time clock reads (patches/0330). time_shifts / time_shift_changes have RLS
 * on with NO policy: read with the service role ONLY after the caller holds
 * 'team.timeclock' (their own) or 'team.timeclock_manage' (everyone's),
 * always filtered by tenant_id (rule 8). Whose rows are read is decided
 * BEFORE these run.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { addDaysIso } from '@/lib/pawn/math'
import { todayInTimezone, wallClockToUtc } from '@/lib/jurisdictions/rules'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { loadActiveStaff, namesById, type StaffPerson } from './staff-server'
import { weekHours, weekOf, type WeekHours } from './timeclock'

export type ShiftView = {
  id: string
  user_id: string
  user_name: string
  clock_in_at: string
  clock_out_at: string | null
  in_method: string
  out_method: string | null
  voided_at: string | null
  void_reason: string | null
  changes: Array<{ kind: string; reason: string; by: string; at: string }>
}

export type TimeclockStore = { timezone: string; weekStart: number; today: string }

/** The store's timezone, week start and today. Throws when they cannot be read: never guess a day. */
export async function loadTimeclockStore(tenantId: string): Promise<TimeclockStore> {
  const admin = createAdminClient()
  const [t, s] = await Promise.all([
    admin.from('tenants').select('timezone').eq('id', tenantId).maybeSingle(),
    admin.from('settings').select('timeclock_week_start').eq('tenant_id', tenantId).maybeSingle(),
  ])
  if (t.error || !t.data?.timezone) throw new Error('timeclock: the store timezone was not read')
  if (s.error) throw new Error(`timeclock: settings not read (${s.error.message})`)
  return { timezone: t.data.timezone, weekStart: s.data?.timeclock_week_start ?? 1, today: todayInTimezone(t.data.timezone) }
}

/** Who is on the clock right now (open shifts), with names. */
export async function loadOnTheClock(tenantId: string): Promise<Array<{ user_id: string; name: string; since: string }>> {
  const { data, error } = await createAdminClient()
    .from('time_shifts')
    .select('user_id, clock_in_at')
    .eq('tenant_id', tenantId)
    .is('clock_out_at', null)
    .is('voided_at', null)
    .order('clock_in_at')
  if (error) throw new Error(`timeclock: open shifts not read (${error.message})`)
  const names = await namesById((data ?? []).map((r) => r.user_id))
  return (data ?? []).map((r) => ({ user_id: r.user_id, name: names.get(r.user_id) ?? '—', since: r.clock_in_at }))
}

/** Is this person clocked in now? (their own button) */
export async function myOpenShift(tenantId: string, userId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from('time_shifts')
    .select('clock_in_at')
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .is('clock_out_at', null)
    .is('voided_at', null)
    .maybeSingle()
  if (error) throw new Error(`timeclock: own shift not read (${error.message})`)
  return data?.clock_in_at ?? null
}

export type WeekView = {
  week: { from: string; to: string }
  store: TimeclockStore
  shifts: ShiftView[]
  hours: Array<WeekHours & { name: string }>
  staff: StaffPerson[]
  now: string
}

/**
 * A week's shifts (voided ones included, shown struck through) for one
 * person or everyone, with each shift's fixes and the week's hours.
 * Shifts that started up to a day before the week are read too, so one
 * crossing midnight into the week counts.
 */
export async function loadWeek(args: { tenantId: string; who: 'all' | string; date: string | null }): Promise<WeekView> {
  const store = await loadTimeclockStore(args.tenantId)
  const week = weekOf(args.date ?? store.today, store.weekStart)
  const fromIso = wallClockToUtc(addDaysIso(week.from, -1), '00:00', store.timezone)
  const toIso = wallClockToUtc(addDaysIso(week.to, 1), '00:00', store.timezone)
  const admin = createAdminClient()
  type Raw = {
    id: string
    user_id: string
    clock_in_at: string
    clock_out_at: string | null
    in_method: string
    out_method: string | null
    voided_at: string | null
    void_reason: string | null
  }
  const [rows, staff] = await Promise.all([
    allRows<Raw>('timeclock_week', (lo, hi) => {
      let q = admin
        .from('time_shifts')
        .select('id, user_id, clock_in_at, clock_out_at, in_method, out_method, voided_at, void_reason')
        .eq('tenant_id', args.tenantId)
        .gte('clock_in_at', fromIso)
        .lt('clock_in_at', toIso)
      if (args.who !== 'all') q = q.eq('user_id', args.who)
      return q.order('clock_in_at').order('id').range(lo, hi)
    }),
    loadActiveStaff(args.tenantId),
  ])
  const changes = new Map<string, ShiftView['changes']>()
  const changedBy: string[] = []
  const rawChanges: Array<{ shift_id: string; kind: string; reason: string; changed_by: string | null; created_at: string }> = []
  for (const part of chunks(rows.map((r) => r.id), 100)) {
    const { data, error } = await admin
      .from('time_shift_changes')
      .select('shift_id, kind, reason, changed_by, created_at')
      .eq('tenant_id', args.tenantId)
      .in('shift_id', part)
      .order('created_at')
    if (error) throw new Error(`timeclock: fixes not read (${error.message})`)
    for (const c of data ?? []) {
      rawChanges.push(c)
      if (c.changed_by) changedBy.push(c.changed_by)
    }
  }
  const names = await namesById([...rows.map((r) => r.user_id), ...changedBy])
  for (const c of rawChanges) {
    const list = changes.get(c.shift_id) ?? []
    list.push({ kind: c.kind, reason: c.reason, by: c.changed_by ? names.get(c.changed_by) ?? '—' : '—', at: c.created_at })
    changes.set(c.shift_id, list)
  }
  const now = new Date().toISOString()
  const shifts: ShiftView[] = rows.map((r) => ({ ...r, user_name: names.get(r.user_id) ?? '—', changes: changes.get(r.id) ?? [] }))
  const hours = weekHours(rows, week, store.timezone, now)
    .map((h) => ({ ...h, name: names.get(h.user_id) ?? '—' }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return { week, store, shifts, hours, staff, now }
}
