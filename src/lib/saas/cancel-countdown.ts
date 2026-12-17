/**
 * A store that cancelled its Sol subscription: how many days it has left
 * (Eddy, 2026-12-17: "every day put it in the dashboard how many days left
 * before lost control of the system"). Pure — cancel-countdown.test.ts.
 *
 * The subscription runs until the end of the period already paid
 * (`cancel_at_period_end`); the count is in the SHOP's days.
 */

export type CancelCountdown = {
  /** Whole days from the shop's today to the day it ends; 0 = it ends today. */
  daysLeft: number
  /** The shop's day it ends, YYYY-MM-DD. */
  endDay: string
}

const dayOf = (iso: string, timeZone: string): string | null => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  // en-CA formats as YYYY-MM-DD.
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  } catch {
    return null
  }
}

export function cancelCountdown(
  sub: { cancel_at_period_end: boolean | null; status: string; current_period_end: string | null; trial_ends_at: string | null } | null,
  today: string,
  timeZone: string,
): CancelCountdown | null {
  if (!sub || sub.cancel_at_period_end !== true) return null
  if (sub.status === 'cancelled' || sub.status === 'incomplete_expired') return null
  const end = sub.current_period_end ?? sub.trial_ends_at
  if (!end) return null
  const endDay = dayOf(end, timeZone)
  if (!endDay) return null
  const days = Math.round((Date.parse(`${endDay}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
  if (!Number.isFinite(days)) return null
  return { daysLeft: Math.max(0, days), endDay }
}
