import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { payoffFromLoan, toMoney, type LoanMoneyEvent } from '@/lib/pawn/math'
import { bringCurrent, monthsText } from '@/lib/pawn/bring-current'
import { chargeModelOf, type EffectiveRules } from '@/lib/jurisdictions/rules'
import { pawnTrackingUrl } from '@/lib/pawn/public-link'
import { ensurePawnToken } from '@/lib/pawn/public-link-server'
import { formatMoney } from '@/lib/format/money'
import type { RenderVars } from './render'

/**
 * The blanks of every pawn-ticket message (reminders, final notice, a
 * clerk's send) — ONE builder so the cron and the Send dialog say the same
 * thing (Eddy, 2026-11-30):
 *   {{amount}}       what it costs to pick the item up today (payoff)
 *   {{amount_due}}   the interest that brings the loan up to date
 *   {{months_text}}  how many months that is ("1 month" / "2 meses")
 *   {{months}}       the same, as a number
 *   {{pawn_link}}    the customer's ticket page, where they can pay
 *                    (/p/<token>; made now if the ticket has none)
 * plus ticket_number and due_date. Money is the shop's own math
 * (chargeModelOf(rules), rule 18).
 */

type Admin = SupabaseClient<Database>

export type LoanForMessage = {
  id: string
  ticket_number: string | null
  principal: number | string
  interest_rate_monthly: number | string
  min_monthly_charge: number | string | null
  issue_date: string
  due_date: string
}

export const LOAN_MESSAGE_COLUMNS =
  'id, ticket_number, principal, interest_rate_monthly, min_monthly_charge, issue_date, due_date'

export async function loanMessageVars(args: {
  admin: Admin
  tenantId: string
  loan: LoanForMessage
  rules: EffectiveRules
  today: string
  /** Who is sending (null = a reminder job): stamped on a link made now. */
  actor: string | null
}): Promise<{ vars: RenderVars; varsByLanguage: { en: RenderVars; es: RenderVars } }> {
  const { admin, tenantId, loan, rules, today } = args
  const { data: rows, error } = await admin
    .from('loan_events')
    .select('id, reverses_event_id, principal_paid, interest_paid, fees_paid, interest_waived, occurred_at')
    .eq('tenant_id', tenantId)
    .eq('loan_id', loan.id)
    .order('occurred_at', { ascending: true })
  if (error) throw new Error(`loan_events: ${error.message}`)
  const events: LoanMoneyEvent[] = (rows ?? []).map((e) => ({
    id: e.id,
    reverses_event_id: e.reverses_event_id,
    principal_paid: Number(e.principal_paid ?? 0),
    interest_paid: Number(e.interest_paid ?? 0),
    fees_paid: Number(e.fees_paid ?? 0),
    interest_waived: Number(e.interest_waived ?? 0),
    occurred_at: e.occurred_at,
  }))
  const charge = chargeModelOf(rules)
  const minCharge = loan.min_monthly_charge == null ? null : toMoney(loan.min_monthly_charge)

  const payoff = payoffFromLoan(
    {
      principal: toMoney(loan.principal),
      interest_rate_monthly: toMoney(loan.interest_rate_monthly),
      issue_date: loan.issue_date,
      min_monthly_charge: minCharge,
    },
    events,
    today,
    charge,
  )
  const current = bringCurrent(
    {
      principal: toMoney(loan.principal),
      monthlyRate: toMoney(loan.interest_rate_monthly),
      minMonthlyCharge: minCharge,
      issueDate: loan.issue_date,
      dueDate: loan.due_date,
      events,
      charge,
    },
    today,
  )
  const token = await ensurePawnToken(admin, tenantId, loan.id, args.actor)

  return {
    vars: {
      ticket_number: loan.ticket_number ?? '',
      due_date: loan.due_date,
      amount: formatMoney(payoff.payoff),
      amount_due: formatMoney(current.amount),
      months: String(current.months),
      pawn_link: pawnTrackingUrl(token) ?? '',
    },
    varsByLanguage: {
      en: { months_text: monthsText(current.months, 'en') },
      es: { months_text: monthsText(current.months, 'es') },
    },
  }
}
