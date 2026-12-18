/**
 * Where the AI phone agent transfers a caller, by day and time (patches/0320;
 * Eddy, 2026-12-18: "send to different numbers depending the time"). Pure —
 * tested in transfer-schedule.test.ts.
 *
 * `tenants.retell_transfer_schedule` is a list of rules, checked in order in
 * the STORE's timezone (rule 18): the first rule whose day and time window hold
 * the moment of the call wins. Outside every rule the call goes to the default
 * (`retell_transfer_number`, else the store's phone). A window is from ≤ now <
 * to on one day; a night that crosses midnight is two rules. Retell asks Sol
 * at the start of each call (the inbound webhook) and gets the number as the
 * dynamic variable `transfer_number`.
 */

import { usE164 } from './prompt'

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type DayKey = (typeof DAY_KEYS)[number]

export type TransferRule = { days: DayKey[]; from: string; to: string; number: string }

/** At most this many rules (also the CHECK of 0320 — change both). */
export const TRANSFER_RULES_MAX = 14

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const E164 = /^\+[1-9][0-9]{7,14}$/

/** A typed phone as E.164; null = not a number. */
function e164(typed: unknown): string | null {
  const digits = String(typed ?? '').replace(/[^0-9+]/g, '')
  if (!digits) return null
  const plain = digits.replace(/^\+/, '')
  const n = digits.startsWith('+') ? digits : plain.length === 10 ? `+1${plain}` : `+${plain}`
  return E164.test(n) ? n : null
}

export type ScheduleError = 'schedule_too_long' | 'schedule_days' | 'schedule_time' | 'schedule_number' | 'schedule_is_ai'

/** The rules as typed on Admin, cleaned. Refusals name the 1-based row (`row`). */
export function cleanTransferSchedule(
  input: unknown,
  aiNumber: string | null,
): { ok: true; rules: TransferRule[] } | { ok: false; error: ScheduleError; row: number } {
  const list = Array.isArray(input) ? input : []
  if (list.length > TRANSFER_RULES_MAX) return { ok: false, error: 'schedule_too_long', row: TRANSFER_RULES_MAX + 1 }
  const rules: TransferRule[] = []
  for (let i = 0; i < list.length; i++) {
    const r = (list[i] ?? {}) as Record<string, unknown>
    const row = i + 1
    const days = DAY_KEYS.filter((d) => Array.isArray(r.days) && r.days.includes(d))
    if (!days.length) return { ok: false, error: 'schedule_days', row }
    const from = String(r.from ?? '').trim()
    const to = String(r.to ?? '').trim()
    if (!HHMM.test(from) || !HHMM.test(to) || from >= to) return { ok: false, error: 'schedule_time', row }
    const number = e164(r.number)
    if (!number) return { ok: false, error: 'schedule_number', row }
    if (aiNumber && number === aiNumber) return { ok: false, error: 'schedule_is_ai', row }
    rules.push({ days, from, to, number })
  }
  return { ok: true, rules }
}

/** A stored schedule read back (never trusted blindly: junk rows are skipped). */
export function readTransferSchedule(stored: unknown): TransferRule[] {
  if (!Array.isArray(stored)) return []
  const out: TransferRule[] = []
  for (const r of stored) {
    const c = cleanTransferSchedule([r], null)
    if (c.ok) out.push(c.rules[0])
  }
  return out
}

/** The store's weekday and "HH:MM" at a moment, in its timezone. Throws on a bad timezone. */
export function shopClock(nowMs: number, timeZone: string): { day: DayKey; hhmm: string } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(
    new Date(nowMs),
  )
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const day = get('weekday').slice(0, 3).toLowerCase() as DayKey
  return { day, hhmm: `${get('hour').padStart(2, '0')}:${get('minute').padStart(2, '0')}` }
}

/** The default transfer: the transfer number, else the store's phone (E.164), else null. */
export function defaultTransfer(t: { retell_transfer_number: string | null; phone: string | null }): string | null {
  return t.retell_transfer_number ?? usE164(t.phone)
}

/** The number for a call at `nowMs`: the first rule that holds, else the default (may be null). */
export function transferNumberAt(rules: ReadonlyArray<TransferRule>, fallback: string | null, nowMs: number, timeZone: string): string | null {
  if (!rules.length) return fallback
  const { day, hhmm } = shopClock(nowMs, timeZone)
  const hit = rules.find((r) => r.days.includes(day) && r.from <= hhmm && hhmm < r.to)
  return hit ? hit.number : fallback
}
