/**
 * The shop's Stripe money, as Stripe keeps it (Eddy, 2026-12-03: "a Stripe
 * financial section … like in Lightspeed that shows deposits and
 * transactions"). Pure — the shapes Stripe answers, turned into rows the
 * screens show. The calls are in financials-server.ts.
 *
 * Nothing here is stored: every number is read from Stripe when the page
 * opens, so the page is always what the bank will see. Amounts stay in whole
 * CENTS (Stripe's unit) until they are shown.
 *
 *   deposit       a Stripe payout to the shop's bank.
 *   transaction   a balance transaction: a charge, a refund, a fee, a
 *                 dispute, an adjustment, or the payout itself.
 */

/** Stripe's balance transaction, as we read it (expand[]=data.source). */
export type StripeBalanceTxn = {
  id: string
  amount: number
  fee: number
  net: number
  currency: string
  type: string
  reporting_category?: string | null
  created: number
  available_on: number
  status: string
  description?: string | null
  source?: StripeTxnSource | string | null
}

/** The charge / refund a transaction came from (only the fields we use). */
export type StripeTxnSource = {
  id: string
  object: string
  payment_intent?: string | null
  charge?: string | { id: string; payment_intent?: string | null } | null
  description?: string | null
  billing_details?: { name?: string | null } | null
  payment_method_details?: {
    type?: string
    card?: { brand?: string | null; last4?: string | null } | null
    card_present?: { brand?: string | null; last4?: string | null } | null
    interac_present?: { brand?: string | null; last4?: string | null } | null
  } | null
}

export type StripePayout = {
  id: string
  amount: number
  currency: string
  arrival_date: number
  created: number
  status: string
  method?: string | null
  type?: string | null
  automatic?: boolean
  description?: string | null
  statement_descriptor?: string | null
  failure_message?: string | null
  destination?: string | { id: string; bank_name?: string | null; last4?: string | null; brand?: string | null } | null
}

/** What a money row is, for the screens and the deposit's totals. */
export type TxnKind = 'charge' | 'refund' | 'dispute' | 'fee' | 'payout' | 'other'

/**
 * Stripe's reporting category decides (it is what Stripe's own reports group
 * by); the older `type` is the fallback when it is missing.
 */
export function txnKind(t: Pick<StripeBalanceTxn, 'type' | 'reporting_category'>): TxnKind {
  const c = t.reporting_category ?? ''
  if (c === 'charge') return 'charge'
  if (c === 'refund' || c === 'partial_capture_reversal') return 'refund'
  if (c === 'dispute' || c === 'dispute_reversal') return 'dispute'
  if (c === 'fee') return 'fee'
  if (c === 'payout' || c === 'payout_reversal') return 'payout'
  if (c) return 'other'
  switch (t.type) {
    case 'charge':
    case 'payment':
      return 'charge'
    case 'refund':
    case 'payment_refund':
      return 'refund'
    case 'adjustment':
      return 'other'
    case 'stripe_fee':
    case 'application_fee':
      return 'fee'
    case 'payout':
    case 'payout_cancel':
    case 'payout_failure':
      return 'payout'
    default:
      return 'other'
  }
}

export type TxnRow = {
  id: string
  kind: TxnKind
  type: string
  /** ISO timestamp the money moved. */
  created: string
  /** 'YYYY-MM-DD' (UTC, as Stripe dates it) the money is in the balance. */
  availableOn: string
  /** 'available' | 'pending'. */
  status: string
  description: string | null
  /** Cents. */
  gross: number
  fee: number
  net: number
  currency: string
  card: { brand: string; last4: string } | null
  customerName: string | null
  /** The PaymentIntent behind it, to find it in Sol Pawn. */
  paymentIntentId: string | null
}

function cardOf(src: StripeTxnSource | null): TxnRow['card'] {
  const d = src?.payment_method_details
  const c = d?.card_present ?? d?.card ?? d?.interac_present ?? null
  if (!c?.last4) return null
  return { brand: c.brand ?? '', last4: c.last4 }
}

function paymentIntentOf(src: StripeTxnSource | null): string | null {
  if (!src) return null
  if (src.payment_intent) return src.payment_intent
  // A refund points at its charge; the PaymentIntent is on that charge.
  if (src.charge && typeof src.charge === 'object') return src.charge.payment_intent ?? null
  return null
}

export function txnRow(t: StripeBalanceTxn): TxnRow {
  const src = t.source && typeof t.source === 'object' ? t.source : null
  return {
    id: t.id,
    kind: txnKind(t),
    type: t.type,
    created: new Date(t.created * 1000).toISOString(),
    availableOn: new Date(t.available_on * 1000).toISOString().slice(0, 10),
    status: t.status,
    description: t.description ?? src?.description ?? null,
    gross: t.amount,
    fee: t.fee,
    net: t.net,
    currency: t.currency,
    card: cardOf(src),
    customerName: src?.billing_details?.name ?? null,
    paymentIntentId: paymentIntentOf(src),
  }
}

export type DepositRow = {
  id: string
  /** Cents. */
  amount: number
  currency: string
  /** 'YYYY-MM-DD' — the day Stripe says it reaches the bank. */
  arrivalDate: string
  created: string
  /** paid | pending | in_transit | canceled | failed */
  status: string
  /** standard | instant */
  method: string | null
  automatic: boolean
  bank: string | null
  failureMessage: string | null
}

export function depositRow(p: StripePayout): DepositRow {
  const dest = p.destination && typeof p.destination === 'object' ? p.destination : null
  const bank = dest
    ? [dest.bank_name ?? dest.brand ?? null, dest.last4 ? `····${dest.last4}` : null].filter(Boolean).join(' ') || null
    : null
  return {
    id: p.id,
    amount: p.amount,
    currency: p.currency,
    arrivalDate: new Date(p.arrival_date * 1000).toISOString().slice(0, 10),
    created: new Date(p.created * 1000).toISOString(),
    status: p.status,
    method: p.method ?? null,
    automatic: p.automatic !== false,
    bank,
    failureMessage: p.failure_message ?? null,
  }
}

export type DepositTotals = {
  /** Cents, gross: what customers paid. */
  charges: number
  chargeCount: number
  /** Cents, gross (negative): money given back. */
  refunds: number
  refundCount: number
  disputes: number
  /** Cents (negative): every Stripe fee, on charges and on its own line. */
  fees: number
  other: number
  /** Cents: what the transactions add up to — the deposit, when it matches. */
  net: number
}

/**
 * What one deposit is made of. The payout's own row is left out (it is the
 * deposit leaving the balance); what remains adds up to the deposit.
 */
export function depositTotals(rows: ReadonlyArray<TxnRow>): DepositTotals {
  const out: DepositTotals = { charges: 0, chargeCount: 0, refunds: 0, refundCount: 0, disputes: 0, fees: 0, other: 0, net: 0 }
  for (const r of rows) {
    if (r.kind === 'payout') continue
    out.net += r.net
    out.fees -= r.fee
    if (r.kind === 'charge') {
      out.charges += r.gross
      out.chargeCount += 1
    } else if (r.kind === 'refund') {
      out.refunds += r.gross
      out.refundCount += 1
    } else if (r.kind === 'dispute') out.disputes += r.gross
    else if (r.kind === 'fee') out.fees += r.gross
    else out.other += r.gross
  }
  return out
}

/** A deposit with what it is made of (null totals = a manual payout). */
export type DepositDayRow = DepositRow & { totals: DepositTotals | null; truncated: boolean }

/** Sum the USD lines of Stripe's balance (cents). */
export function usdOf(lines: ReadonlyArray<{ amount: number; currency: string }> | null | undefined): number {
  return (lines ?? []).filter((l) => l.currency === 'usd').reduce((s, l) => s + l.amount, 0)
}

/** Cents → dollars for display. */
export function centsToDollars(c: number): number {
  return Math.round(c) / 100
}

/** Where a Stripe payment is in Sol Pawn. */
export type SolPawnLink = {
  kind: 'sale' | 'layaway' | 'loan' | 'order'
  href: string
  label: string
}

export type BalanceSummary = {
  /** Cents. */
  available: number
  pending: number
  /** Deposits already sent, not yet in the bank. */
  inTransit: number
  nextArrival: string | null
}

export type Page<T> = { rows: T[]; hasMore: boolean; lastId: string | null }

export type TxnFilter = 'all' | 'charge' | 'refund'

export type DepositDetail = {
  deposit: DepositRow
  rows: TxnRow[]
  /** A manual payout: Stripe does not say which transactions it carried. */
  manual: boolean
  /** Too many to read in one page view: the list was cut. */
  truncated: boolean
}
