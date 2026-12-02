import { addDaysIso, daysBetween } from '@/lib/pawn/math'

/**
 * The side-by-side report compares a period with the one just before it, of
 * the same length (Dec 1-15 → Nov 16-30). Pure, so it is tested.
 */
export function priorRange(from: string, to: string): { from: string; to: string } {
  const days = daysBetween(from, to) + 1
  return { from: addDaysIso(from, -days), to: addDaysIso(from, -1) }
}

/** Change against the prior period, as a fraction (0.25 = +25%); null when there is nothing to compare with. */
export function change(current: number, prior: number): number | null {
  if (prior === 0) return null
  return (current - prior) / Math.abs(prior)
}

/** The period metrics the report shows per store (all in the store's own day). */
export const PERIOD_METRICS = [
  'salesNet',
  'salesCount',
  'interest',
  'pawnsCount',
  'pawnsPrincipal',
  'redemptions',
  'forfeitures',
  'buysCount',
  'buysPaid',
  'repairsOpened',
  'piecesSold',
] as const
export type PeriodMetric = (typeof PERIOD_METRICS)[number]
export type PeriodValues = Record<PeriodMetric, number>
export const MONEY_METRICS: ReadonlySet<PeriodMetric> = new Set(['salesNet', 'interest', 'pawnsPrincipal', 'buysPaid'])

export const ZERO_PERIOD: PeriodValues = Object.fromEntries(PERIOD_METRICS.map((m) => [m, 0])) as PeriodValues

export function addPeriods(a: PeriodValues, b: PeriodValues): PeriodValues {
  return Object.fromEntries(PERIOD_METRICS.map((m) => [m, a[m] + b[m]])) as PeriodValues
}
