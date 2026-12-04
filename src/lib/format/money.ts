/**
 * Money formatter — locale-aware USD with 2 decimals. Used across all
 * report renderers (UI, PDF, CSV) so per-row presentation is consistent.
 */

import { shopDateTime } from './datetime'

export function formatMoney(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return '—'
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function formatPercent(decimal: number | null | undefined): string {
  if (decimal == null || !isFinite(decimal)) return '—'
  return `${(decimal * 100).toFixed(2)}%`
}

/** A stored fraction as the percent a person reads and types: 0.125 → "12.5". */
export function fractionToPercent(fraction: number): string {
  return String(Math.round(fraction * 10000) / 100)
}

export function formatNumber(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return '—'
  return n.toLocaleString('en-US')
}

/**
 * Convert an ISO date or timestamp to a short date string ("8/22/2026").
 *
 * A bare date ("2026-08-22": an issue date, a due date) is a calendar day,
 * not an instant. `new Date('2026-08-22')` is midnight UTC, which west of
 * Greenwich is still the evening of the 21st — every such date printed one
 * day early. A bare date is read as that calendar day; a timestamp is shown
 * as the SHOP's day (`timeZone` = tenants.timezone, rule 18).
 *
 * Fixed locale + explicit timezone: the server render (UTC) and the browser
 * print the same text, so a client component never trips React #418.
 */
export function shortDate(s: string | null | undefined, timeZone: string): string {
  if (!s) return '—'
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  const d = day ? new Date(`${s}T12:00:00Z`) : new Date(s)
  if (!isFinite(d.getTime())) return '—'
  return d.toLocaleDateString('en-US', { timeZone: day ? 'UTC' : timeZone })
}

/** "8/22/2026 1:05 PM" in the shop's timezone (see shortDate). */
export function shortDateTime(s: string | null | undefined, timeZone: string): string {
  if (!s) return '—'
  return shopDateTime(s, timeZone) || '—'
}
