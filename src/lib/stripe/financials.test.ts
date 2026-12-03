import { describe, expect, it } from 'vitest'
import { depositRow, depositTotals, moneyTotals, pendingByDay, txnKind, txnRow, usdOf, type StripeBalanceTxn } from './financials'

const base: StripeBalanceTxn = {
  id: 'txn_1',
  amount: 10800,
  fee: 340,
  net: 10460,
  currency: 'usd',
  type: 'charge',
  reporting_category: 'charge',
  created: 1764770400, // 2025-12-03T14:00:00Z
  available_on: 1764892800,
  status: 'available',
  description: null,
  source: null,
}

describe('txnKind', () => {
  it('reads the reporting category first', () => {
    expect(txnKind({ type: 'payment', reporting_category: 'charge' })).toBe('charge')
    expect(txnKind({ type: 'adjustment', reporting_category: 'dispute' })).toBe('dispute')
    expect(txnKind({ type: 'stripe_fee', reporting_category: 'fee' })).toBe('fee')
    expect(txnKind({ type: 'payout', reporting_category: 'payout' })).toBe('payout')
    expect(txnKind({ type: 'adjustment', reporting_category: 'other_adjustment' })).toBe('other')
  })
  it('falls back to the type', () => {
    expect(txnKind({ type: 'refund' })).toBe('refund')
    expect(txnKind({ type: 'stripe_fee' })).toBe('fee')
    expect(txnKind({ type: 'something_new' })).toBe('other')
  })
})

describe('txnRow', () => {
  it('takes the card and the PaymentIntent from a reader charge', () => {
    const r = txnRow({
      ...base,
      source: {
        id: 'ch_1',
        object: 'charge',
        payment_intent: 'pi_1',
        description: '15657',
        billing_details: { name: 'ANA PEREZ' },
        payment_method_details: { type: 'card_present', card_present: { brand: 'visa', last4: '0379' } },
      },
    })
    expect(r).toMatchObject({
      kind: 'charge',
      gross: 10800,
      fee: 340,
      net: 10460,
      description: '15657',
      card: { brand: 'visa', last4: '0379' },
      customerName: 'ANA PEREZ',
      paymentIntentId: 'pi_1',
      created: '2025-12-03T14:00:00.000Z',
    })
  })
  it("a refund's PaymentIntent comes from its charge", () => {
    const r = txnRow({
      ...base,
      type: 'refund',
      reporting_category: 'refund',
      amount: -500,
      fee: 0,
      net: -500,
      source: { id: 're_1', object: 'refund', charge: { id: 'ch_1', payment_intent: 'pi_9' } },
    })
    expect(r.kind).toBe('refund')
    expect(r.paymentIntentId).toBe('pi_9')
    expect(r.card).toBeNull()
  })
})

describe('depositTotals', () => {
  it('adds up to the deposit, the payout row left out', () => {
    const rows = [
      txnRow(base),
      txnRow({ ...base, id: 'txn_2', amount: 5000, fee: 175, net: 4825 }),
      txnRow({ ...base, id: 'txn_3', type: 'refund', reporting_category: 'refund', amount: -1000, fee: 0, net: -1000 }),
      txnRow({ ...base, id: 'txn_4', type: 'stripe_fee', reporting_category: 'fee', amount: -1500, fee: 0, net: -1500 }),
      txnRow({ ...base, id: 'txn_5', type: 'payout', reporting_category: 'payout', amount: -12785, fee: 0, net: -12785 }),
    ]
    const t = depositTotals(rows)
    expect(t).toEqual({
      charges: 15800,
      chargeCount: 2,
      refunds: -1000,
      refundCount: 1,
      disputes: 0,
      fees: -340 - 175 - 1500,
      other: 0,
      net: 10460 + 4825 - 1000 - 1500,
    })
    // gross + refunds + fees = net
    expect(t.charges + t.refunds + t.disputes + t.fees + t.other).toBe(t.net)
    expect(t.net).toBe(12785)
  })
})

describe('depositRow', () => {
  it('names the bank', () => {
    const d = depositRow({
      id: 'po_1',
      amount: 12785,
      currency: 'usd',
      arrival_date: 1764892800,
      created: 1764806400,
      status: 'paid',
      method: 'standard',
      automatic: true,
      destination: { id: 'ba_1', bank_name: 'BANK OF AMERICA', last4: '6789' },
    })
    expect(d).toMatchObject({ arrivalDate: '2025-12-05', bank: 'BANK OF AMERICA ····6789', status: 'paid', automatic: true })
  })
})

describe('usdOf', () => {
  it('sums only dollars', () => {
    expect(usdOf([{ amount: 100, currency: 'usd' }, { amount: 5, currency: 'cad' }, { amount: -20, currency: 'usd' }])).toBe(80)
    expect(usdOf(null)).toBe(0)
  })
})

describe('moneyTotals / pendingByDay', () => {
  const tz = 'America/New_York'
  const c = (id: string, iso: string, gross: number, fee: number, status = 'pending') =>
    txnRow({ ...base, id, amount: gross, fee, net: gross - fee, status, created: Date.parse(iso) / 1000, available_on: Date.parse('2026-12-10T00:00:00Z') / 1000 })
  const rows = [
    c('a', '2026-12-03T20:46:00Z', 2150, 63),
    c('b', '2026-12-03T14:43:00Z', 3225, 92),
    // 9:30 PM in Tampa on 12/2 = 02:30 UTC on 12/3: counts on 12/2.
    c('d', '2026-12-03T02:30:00Z', 10000, 275),
    c('e', '2026-11-30T15:00:00Z', 500, 19, 'available'),
  ]
  it('totals amount, fee, net and the fee percent of what was charged', () => {
    expect(moneyTotals(rows)).toEqual({ count: 4, gross: 15875, fee: 449, net: 15426, charged: 15875, feePct: 2.83 })
  })
  it('a refund lowers the amount but not the percent base', () => {
    const t = moneyTotals([c('a', '2026-12-03T20:46:00Z', 10000, 300), txnRow({ ...base, id: 'r', type: 'refund', reporting_category: 'refund', amount: -1000, fee: 0, net: -1000 })])
    expect(t).toMatchObject({ gross: 9000, fee: 300, net: 8700, feePct: 3 })
  })
  it('groups what is still pending by the shop day it was taken', () => {
    const days = pendingByDay(rows, tz)
    expect(days.map((d) => [d.day, d.count, d.gross, d.fee, d.net])).toEqual([
      ['2026-12-03', 2, 5375, 155, 5220],
      ['2026-12-02', 1, 10000, 275, 9725],
    ])
    expect(days[0].availableOn).toBe('2026-12-10')
  })
})
