/**
 * What a pawn reminder tells the customer to pay to keep the loan (Eddy,
 * 2026-11-30: "don't just send the payoff — give them the amount to bring it
 * up to date; one month, tell them that month; more than one, tell them").
 *
 * Months = the fewest periods that leave the loan not past due today
 * (`periodsToBringCurrent`: 1 when it is not late yet). Amount = the interest
 * that moves the due date that far (`extensionCost`, the counter's own
 * figure — interest already paid counts). Pure.
 */

import { extensionCost, periodsToBringCurrent, RATE_PERIOD_DAYS } from './math'

export type BringCurrentLoan = Parameters<typeof extensionCost>[0]

export function bringCurrent(loan: BringCurrentLoan, today: string): { months: number; amount: number } {
  const periodDays = loan.charge.periodDays > 0 ? loan.charge.periodDays : RATE_PERIOD_DAYS
  const months = periodsToBringCurrent(loan.dueDate, today, periodDays)
  return { months, amount: extensionCost(loan, months) }
}

/** "1 month" / "3 months", "1 mes" / "3 meses". */
export function monthsText(months: number, lang: 'en' | 'es'): string {
  if (lang === 'es') return months === 1 ? '1 mes' : `${months} meses`
  return months === 1 ? '1 month' : `${months} months`
}
