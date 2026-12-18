/**
 * Commissions (patches/0329; Eddy, 2026-12-19). Pure rules the settings
 * page, the report and its exports share. What earns, how much and when is
 * the DATABASE's (commission_sync_sale / _repair) — never figured here.
 *
 *   - A rate is typed as a PERCENT ("5", "2.5") and stored as a fraction
 *     numeric(6,4): at most two decimals of a percent.
 *   - A category's % wins over the person's % (the database's
 *     commission_rate_for); keys = the inventory categories + 'repair' (a
 *     repair ticket) + 'other' (a sale line with no piece).
 *   - Who a report shows: your own, or everyone / one person with
 *     'team.commissions_all' (`commissionsWho`).
 */

import { Constants } from '@/types/database'

export const COMMISSION_EXTRA_CATEGORIES = ['repair', 'other'] as const

/** Every key a category rate may have. */
export function commissionCategories(): string[] {
  return [...Constants.public.Enums.inventory_category, ...COMMISSION_EXTRA_CATEGORIES]
}

/** "5" / "2.5" / "" → 0.05 / 0.025 / null (no rate); anything else → 'bad'. */
export function percentToRate(text: string): number | null | 'bad' {
  const t = (text ?? '').trim().replace(/%$/, '').trim()
  if (t === '') return null
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return 'bad'
  const n = Number(t)
  if (!(n >= 0 && n <= 100)) return 'bad'
  return Math.round(n * 100) / 10000
}

/** 0.025 → "2.5". */
export function rateToPercent(rate: number | null): string {
  if (rate == null) return ''
  return String(Math.round(rate * 10000) / 100)
}

export type CommissionEntry = {
  user_id: string
  amount: number
  basis: number
  reason: string
}

export type CommissionTotal = { user_id: string; earned: number; takenBack: number; net: number; basis: number; lines: number }

/** Totals per person, in whole cents, largest net first. */
export function commissionTotals(entries: ReadonlyArray<CommissionEntry>): CommissionTotal[] {
  const by = new Map<string, { e: number; t: number; b: number; n: number }>()
  for (const x of entries) {
    const c = by.get(x.user_id) ?? { e: 0, t: 0, b: 0, n: 0 }
    const cents = Math.round(x.amount * 100)
    if (cents >= 0) c.e += cents
    else c.t += cents
    c.b += Math.round(x.basis * 100)
    c.n += 1
    by.set(x.user_id, c)
  }
  return [...by.entries()]
    .map(([user_id, c]) => ({ user_id, earned: c.e / 100, takenBack: c.t / 100, net: (c.e + c.t) / 100, basis: c.b / 100, lines: c.n }))
    .sort((a, b) => b.net - a.net)
}

/** Whose commissions a page shows: your own, unless you may see everyone's. */
export function commissionsWho(asked: string | null | undefined, ctx: { userId: string; canAll: boolean }): 'all' | string {
  if (!ctx.canAll) return ctx.userId
  if (!asked || asked === 'all') return 'all'
  if (asked === 'me') return ctx.userId
  return /^[0-9a-f-]{36}$/i.test(asked) ? asked : 'all'
}
