/**
 * Time clock (patches/0330; Eddy, 2026-12-19). Pure rules the Time clock and
 * Hours pages and the export share. Who clocked in when is the DATABASE's
 * (timeclock_punch / _fix / _void); this only adds it up.
 *
 *   - A week starts on the store's day (settings.timeclock_week_start,
 *     0 = Sunday … 6 = Saturday) and is counted on the SHOP's clock (rule 18).
 *   - A shift crossing the week's edge counts only its minutes inside it.
 *   - Overtime = minutes past 40 hours in the week (display only: no payroll).
 *   - A shift still open from before today (the shop's day) is a forgotten
 *     clock-out: flagged for a manager, never closed by itself.
 */

import { addDaysIso } from '@/lib/pawn/math'
import { wallClockToUtc } from '@/lib/jurisdictions/rules'

export const OVERTIME_AFTER_MINUTES = 40 * 60

export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const

/** The week (inclusive days) holding `date`, starting on `weekStart`. */
export function weekOf(date: string, weekStart: number): { from: string; to: string } {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
  const back = (dow - weekStart + 7) % 7
  const from = addDaysIso(date, -back)
  return { from, to: addDaysIso(from, 6) }
}

export type ShiftLike = { user_id: string; clock_in_at: string; clock_out_at: string | null; voided_at?: string | null }

/** Minutes of a shift inside [fromIso, toIso); an open shift counts up to `nowIso`. */
export function minutesInside(s: ShiftLike, fromIso: string, toIso: string, nowIso: string): number {
  if (s.voided_at) return 0
  const a = Math.max(Date.parse(s.clock_in_at), Date.parse(fromIso))
  const b = Math.min(Date.parse(s.clock_out_at ?? nowIso), Date.parse(toIso))
  return b > a ? Math.floor((b - a) / 60000) : 0
}

export type WeekHours = { user_id: string; minutes: number; regular: number; overtime: number; shifts: number; open: boolean }

/** Each person's minutes in the week on the shop's clock: regular (first 40 h) and overtime. */
export function weekHours(
  shifts: ReadonlyArray<ShiftLike>,
  week: { from: string; to: string },
  timezone: string,
  nowIso: string,
): WeekHours[] {
  const fromIso = wallClockToUtc(week.from, '00:00', timezone)
  const toIso = wallClockToUtc(addDaysIso(week.to, 1), '00:00', timezone)
  const by = new Map<string, WeekHours>()
  for (const s of shifts) {
    if (s.voided_at) continue
    const m = minutesInside(s, fromIso, toIso, nowIso)
    const cur = by.get(s.user_id) ?? { user_id: s.user_id, minutes: 0, regular: 0, overtime: 0, shifts: 0, open: false }
    cur.minutes += m
    cur.shifts += 1
    if (!s.clock_out_at) cur.open = true
    by.set(s.user_id, cur)
  }
  return [...by.values()].map((h) => ({
    ...h,
    regular: Math.min(h.minutes, OVERTIME_AFTER_MINUTES),
    overtime: Math.max(0, h.minutes - OVERTIME_AFTER_MINUTES),
  }))
}

/** Still clocked in from before today's start on the shop's clock = a forgotten clock-out. */
export function isForgotten(s: ShiftLike, today: string, timezone: string): boolean {
  if (s.voided_at || s.clock_out_at) return false
  return Date.parse(s.clock_in_at) < Date.parse(wallClockToUtc(today, '00:00', timezone))
}

/** 465 → "7:45"; hours and minutes, never a decimal. */
export function hoursText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

/** 465 → 7.75 (two decimals), for a spreadsheet. */
export function decimalHours(minutes: number): number {
  return Math.round((minutes / 60) * 100) / 100
}

/** The reasons the database gives, as one code the screens translate. */
export const TIMECLOCK_ERRORS = [
  'timeclock_not_staff',
  'timeclock_open_too_long',
  'timeclock_too_soon',
  'timeclock_reason',
  'timeclock_bad_times',
  'timeclock_overlap',
  'timeclock_not_found',
  'timeclock_voided',
] as const
export type TimeclockError = (typeof TIMECLOCK_ERRORS)[number] | 'failed'

export function timeclockErrorCode(message: string | null | undefined): TimeclockError {
  const m = (message ?? '').trim()
  const hit = TIMECLOCK_ERRORS.find((k) => m.includes(k))
  return hit ?? 'failed'
}
