/**
 * Sales CRM calendar — appointments with customers (patches/0327; Eddy,
 * 2026-12-19). Pure rules the page, the actions and the reminder job share.
 *
 *   - Each person sees and works THEIR OWN appointments; a person with
 *     'clienteling.manage' sees everyone's and may book / change for anyone
 *     (`calendarWho`, `mayActOnAppointment`, `mayBookFor`).
 *   - Times are typed on the SHOP's clock and stored as instants
 *     (`cleanAppointment` → wallClockToUtc with the store's timezone; rule 18).
 *   - The kind / status lists are ALSO CHECKs in 0327 — change both.
 */

import { addDaysIso } from '@/lib/pawn/math'
import { wallClockToUtc } from '@/lib/jurisdictions/rules'

export const APPOINTMENT_KINDS = ['consultation', 'viewing', 'pickup', 'fitting', 'appraisal', 'repair', 'custom_design', 'other'] as const
export type AppointmentKind = (typeof APPOINTMENT_KINDS)[number]

export const APPOINTMENT_STATUSES = ['scheduled', 'done', 'no_show', 'cancelled'] as const
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number]
/** What a person may close an appointment as. */
export const APPOINTMENT_CLOSE_STATUSES = ['done', 'no_show', 'cancelled'] as const
export type AppointmentCloseStatus = (typeof APPOINTMENT_CLOSE_STATUSES)[number]

/** Lengths offered (minutes); the database allows up to 12 hours. */
export const APPOINTMENT_LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240] as const
export const APPOINTMENT_MAX_MINUTES = 12 * 60

export const CALENDAR_VIEWS = ['day', 'week', 'month'] as const
export type CalendarView = (typeof CALENDAR_VIEWS)[number]

/** Hours the day / week grid draws (the shop's clock); earlier / later appointments still show, pinned to the edge. */
export const GRID_START_HOUR = 8
export const GRID_END_HOUR = 20

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

/** The calendar's first and last day (inclusive) for a view around `date`. Weeks start on Sunday. */
export function calendarRange(view: CalendarView, date: string): { from: string; to: string } {
  if (view === 'day') return { from: date, to: date }
  if (view === 'week') {
    const from = addDaysIso(date, -weekdayOf(date))
    return { from, to: addDaysIso(from, 6) }
  }
  const first = `${date.slice(0, 7)}-01`
  const nextMonth = new Date(`${first}T00:00:00Z`)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
  const last = addDaysIso(nextMonth.toISOString().slice(0, 10), -1)
  return { from: addDaysIso(first, -weekdayOf(first)), to: addDaysIso(last, 6 - weekdayOf(last)) }
}

/** The date the arrows move to: one day / week / month back or ahead. */
export function stepDate(view: CalendarView, date: string, dir: -1 | 1): string {
  if (view === 'day') return addDaysIso(date, dir)
  if (view === 'week') return addDaysIso(date, 7 * dir)
  const d = new Date(`${date.slice(0, 7)}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + dir)
  return d.toISOString().slice(0, 10)
}

/** Every day from `from` to `to`, inclusive. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to && out.length < 62; d = addDaysIso(d, 1)) out.push(d)
  return out
}

/** An instant on the shop's clock: its date and minutes after midnight. */
export function shopClock(iso: string, timezone: string): { date: string; minutes: number; time: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(iso))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  const hh = get('hour')
  const mm = get('minute')
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(hh) * 60 + Number(mm), time: `${hh}:${mm}` }
}

export type AppointmentError =
  | 'bad_date'
  | 'bad_time'
  | 'bad_length'
  | 'bad_kind'
  | 'title_too_long'
  | 'notes_too_long'

export type AppointmentInput = {
  date: string
  time: string
  minutes: number
  kind: string
  title: string
  notes: string
}

export type CleanAppointment = {
  starts_at: string
  ends_at: string
  kind: AppointmentKind
  title: string | null
  notes: string | null
}

/** What was typed, on the shop's clock → what is stored. */
export function cleanAppointment(
  input: AppointmentInput,
  timezone: string,
): { ok: true; value: CleanAppointment } | { ok: false; error: AppointmentError } {
  if (!isIsoDate(input.date)) return { ok: false, error: 'bad_date' }
  if (typeof input.time !== 'string' || !TIME.test(input.time)) return { ok: false, error: 'bad_time' }
  const minutes = Number(input.minutes)
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > APPOINTMENT_MAX_MINUTES) return { ok: false, error: 'bad_length' }
  if (!(APPOINTMENT_KINDS as ReadonlyArray<string>).includes(input.kind)) return { ok: false, error: 'bad_kind' }
  const title = (input.title ?? '').trim()
  const notes = (input.notes ?? '').trim()
  if (title.length > 120) return { ok: false, error: 'title_too_long' }
  if (notes.length > 2000) return { ok: false, error: 'notes_too_long' }
  const starts = wallClockToUtc(input.date, input.time, timezone)
  const ends = new Date(new Date(starts).getTime() + minutes * 60_000).toISOString()
  return {
    ok: true,
    value: { starts_at: starts, ends_at: ends, kind: input.kind as AppointmentKind, title: title || null, notes: notes || null },
  }
}

/** Whose calendar a page shows: a person without manage only ever sees their own. */
export function calendarWho(asked: string | null | undefined, ctx: { userId: string; canManage: boolean }): 'all' | string {
  if (!ctx.canManage) return ctx.userId
  if (!asked || asked === 'me') return ctx.userId
  if (asked === 'all') return 'all'
  return /^[0-9a-f-]{36}$/i.test(asked) ? asked : ctx.userId
}

/** Change, move or close: the person it is with, or a manager. */
export function mayActOnAppointment(a: { assignedTo: string; userId: string; canManage: boolean }): boolean {
  return a.canManage || a.assignedTo === a.userId
}

/** Book (or hand over) an appointment WITH `to`: yourself, or anyone for a manager. */
export function mayBookFor(a: { to: string; userId: string; canManage: boolean }): boolean {
  return a.canManage || a.to === a.userId
}

/** Where an appointment sits in the day grid: top and height as fractions of the grid. */
export function gridSpan(
  startMinutes: number,
  endMinutes: number,
): { top: number; height: number } {
  const lo = GRID_START_HOUR * 60
  const hi = GRID_END_HOUR * 60
  const s = Math.min(Math.max(startMinutes, lo), hi - 15)
  const e = Math.min(Math.max(endMinutes, s + 15), hi)
  return { top: (s - lo) / (hi - lo), height: (e - s) / (hi - lo) }
}

/** "Monday, December 21" / "lunes, 21 de diciembre" and "2:30 PM" / "2:30 p. m." on the store's clock. */
export function reminderWords(startsAt: string, timezone: string) {
  const at = new Date(startsAt)
  const words = (locale: string) => ({
    appointment_date: new Intl.DateTimeFormat(locale, { timeZone: timezone, weekday: 'long', month: 'long', day: 'numeric' }).format(at),
    appointment_time: new Intl.DateTimeFormat(locale, { timeZone: timezone, hour: 'numeric', minute: '2-digit' }).format(at),
  })
  return { en: words('en-US'), es: words('es-US') }
}
