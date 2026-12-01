// src/lib/leadsonline/schedule.ts
//
// When the two LeadsOnline night jobs run, for the Police report page to
// say so in the shop's own time. Vercel cron runs in UTC; these MUST match
// vercel.json (schedule.test.ts checks it). Pure.

/** /api/cron/leadsonline-send-tickets — UTC hour:minute. */
export const NIGHTLY_SEND_UTC = { hour: 10, minute: 15 } as const
/** /api/cron/leadsonline-no-transactions — UTC hour:minute. */
export const NO_TRANSACTIONS_UTC = { hour: 10, minute: 45 } as const

/**
 * A daily UTC time as the shop's clock shows it on `day` (YYYY-MM-DD) —
 * daylight saving moves it by an hour.
 */
export function shopClockTime(
  utc: { hour: number; minute: number },
  timeZone: string,
  day: string,
  locale: string,
): string {
  const [y, m, d] = day.split('-').map(Number)
  const at = new Date(Date.UTC(y, m - 1, d, utc.hour, utc.minute))
  return at.toLocaleTimeString(locale, { timeZone, hour: 'numeric', minute: '2-digit' })
}
