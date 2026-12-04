/**
 * Tiny relative-time formatter shared across the app. Intentionally
 * dependency-free — date-fns / dayjs would be overkill for one helper.
 *
 * Output:
 *   < 60s          "12s ago"
 *   < 60m          "8m ago"
 *   < 24h          "3h ago"
 *   < 7d           "5d ago"
 *   else           the shop's date (e.g. "04/26/2026")
 */
export function relativeTime(date: Date | string, timeZone: string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  const t = d.getTime()
  if (!isFinite(t)) return ''
  const diffSec = Math.max(0, (Date.now() - t) / 1000)
  if (diffSec < 60) return `${Math.floor(diffSec)}s ago`
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`
  return shopDate(d.toISOString(), timeZone)
}

/**
 * "11/21/2026 1:05 PM" in the shop's timezone (rule 18). Fixed locale and
 * timezone, so the server render and the browser print the SAME text — a
 * bare toLocaleString() in a client component that is also rendered on the
 * server (UTC on Vercel) breaks hydration (React #418).
 */
export function shopDateTime(iso: string, timezone: string): string {
  const d = new Date(iso)
  if (!isFinite(d.getTime())) return ''
  return d.toLocaleString('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
  }).replace(',', '')
}

/** "11/21/2026" — the shop's calendar day of a moment (rule 18), no time. */
export function shopDate(iso: string, timezone: string): string {
  const d = new Date(iso)
  if (!isFinite(d.getTime())) return ''
  return d.toLocaleDateString('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

/**
 * Absolute timestamp for tooltips: date + time in the shop's timezone.
 */
export function absoluteTimestamp(date: Date | string, timeZone: string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  if (!isFinite(d.getTime())) return ''
  return shopDateTime(d.toISOString(), timeZone)
}
