'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { resolvePortalCustomer } from '@/lib/portal/customer'
import { payoffFromLoan } from '@/lib/pawn/math'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { chargeModelOf, todayInTimezone } from '@/lib/jurisdictions/rules'
import { createCheckoutSession } from '@/lib/stripe/payment-link'
import { logAudit } from '@/lib/audit'
import { insertStripeLink } from '@/lib/portal/stripe-payment-links'
import type {
  LoanEventRow,
  LoanRow,
  StripePaymentLinkInsert,
} from '@/types/database-aliases'
import type { PayoffActionResult } from './action-types'
import { activePoliceHolds } from '@/lib/pawn/police-hold'
import { loanFirearmCheck } from '@/lib/ffl/server'
import { portalReturnBase } from '@/lib/portal/access-server'

/**
 * Create a Stripe Checkout Session for the current payoff balance on a loan
 * the active client owns. Returns the hosted Checkout URL — the client
 * component does window.location.assign() to it.
 *
 * Tenant + customer scoping is enforced via resolvePortalCustomer() (which
 * resolves the customer row via auth_user_id) and a sanity check that the
 * loan's customer_id matches.
 *
 * Idempotency-on-pending: we don't recycle existing pending sessions —
 * Stripe sessions expire in 24h, and we'd rather always have a fresh
 * payoff amount given accruing interest.
 */
export async function createLoanPayoffSession(args: {
  loanId: string
}): Promise<PayoffActionResult> {
  let portal
  try {
    portal = await resolvePortalCustomer()
  } catch {
    return { ok: false, error: 'forbidden' }
  }

  const admin = createAdminClient()

  // Load the loan + events for live payoff calc.
  const loanLookup = await admin
    .from('loans')
    .select(
      `id, tenant_id, customer_id, ticket_number, principal,
       interest_rate_monthly, min_monthly_charge, issue_date, status,
       deleted_at,
       events:loan_events(id, reverses_event_id, principal_paid, interest_paid, fees_paid, interest_waived, occurred_at)`,
    )
    .eq('id', args.loanId)
    .maybeSingle()

  if (loanLookup.error || !loanLookup.data) {
    return { ok: false, error: 'not_found' }
  }

  type LoanWithEvents = LoanRow & {
    events?: Pick<
      LoanEventRow,
      'id' | 'reverses_event_id' | 'principal_paid' | 'interest_paid' | 'fees_paid' | 'interest_waived' | 'occurred_at'
    >[] | null
  }
  const loan = loanLookup.data as unknown as LoanWithEvents

  if (loan.deleted_at) return { ok: false, error: 'not_found' }
  if (loan.tenant_id !== portal.tenantId) return { ok: false, error: 'forbidden' }
  if (loan.customer_id !== portal.customerId) {
    return { ok: false, error: 'forbidden' }
  }
  if (
    loan.status === 'redeemed' ||
    loan.status === 'forfeited' ||
    loan.status === 'voided'
  ) {
    return { ok: false, error: 'closed' }
  }

  const events = loan.events ?? []
  // The amount charged here must be the amount the webhook will book: same
  // day (the shop's, not UTC's) and same way of charging.
  const rules = await loadTenantRules(admin, portal.tenantId)
  const payoff = payoffFromLoan(
    {
      principal: loan.principal,
      interest_rate_monthly: loan.interest_rate_monthly,
      issue_date: loan.issue_date,
      min_monthly_charge: loan.min_monthly_charge,
    },
    events,
    todayInTimezone(rules.timezone),
    chargeModelOf(rules),
  )

  if (payoff.payoff <= 0) return { ok: false, error: 'closed' }
  // Police hold (patches/0157): the ticket cannot be redeemed — no payoff link.
  if ((await activePoliceHolds(loan.tenant_id, loan.id)).length > 0) {
    return { ok: false, error: 'police_hold' }
  }
  // A firearm comes out in person, after Form 4473 + NICS (patches/0158).
  if ((await loanFirearmCheck(loan.tenant_id, loan.id)).hasFirearm) {
    return { ok: false, error: 'firearm' }
  }

  let session
  try {
    session = await createCheckoutSession({
      tenantId: portal.tenantId,
      kind: 'loan_payoff',
      sourceId: loan.id,
      customerId: portal.customerId,
      amount: payoff.payoff,
      description: `Loan ${loan.ticket_number ?? ''} payoff`.trim(),
      returnPath: `/portal/loans/${loan.id}`,
      // Back to the shop's own portal address when paid from it (patches/0273).
      returnBase: await portalReturnBase(portal.tenantId),
      customerEmail: portal.customerEmail,
      metadata: {
        ticket_number: loan.ticket_number ?? '',
      },
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'stripe_failed'
    if (msg === 'tenant_stripe_not_connected') {
      return { ok: false, error: 'no_stripe' }
    }
    return { ok: false, error: 'stripe_failed' }
  }

  if (!session.url || !session.id) {
    return { ok: false, error: 'stripe_failed' }
  }

  // Persist a stripe_payment_links row so the webhook can match the
  // session back to a loan.
  const insert: StripePaymentLinkInsert = {
    tenant_id: portal.tenantId,
    source_kind: 'loan_payoff',
    source_id: loan.id,
    customer_id: portal.customerId,
    stripe_session_id: session.id,
    checkout_url: session.url,
    stripe_account_id: session.chargeAccountId,
    amount: payoff.payoff,
    status: 'pending',
  }

  const linkRow = await insertStripeLink(insert)

  if (!linkRow) {
    // The webhook applies a payment ONLY when this row exists (it never
    // trusts session metadata). Without the row the customer would pay and
    // the loan would not move — so do not hand out the Checkout URL.
    console.error('[portal] stripe_payment_links insert failed for', session.id)
    return { ok: false, error: 'stripe_failed' }
  }

  await logAudit({
    tenantId: portal.tenantId,
    userId: portal.userId,
    action: 'create',
    tableName: 'stripe_payment_links',
    recordId: linkRow.id,
    changes: {
      source_kind: 'loan_payoff',
      source_id: loan.id,
      amount: payoff.payoff,
    },
  })

  return { ok: true, checkoutUrl: session.url }
}
