import { describe, expect, it } from 'vitest'
import { calendarDay, cancellationSummary, downPaymentId, lastPaymentAt, layawayItemMath, layawayStatusView } from './layaway-detail'

const base = {
  status: 'active',
  total_due: 278.2,
  paid_total: 30,
  down_payment: 30,
  schedule_kind: 'monthly',
  first_payment_due: '2026-02-04',
  final_due_date: '2026-04-05',
  cancelled_at: null,
}

describe('layawayStatusView', () => {
  it('active: what is left and the next installment not covered', () => {
    const v = layawayStatusView(base, null, '2026-01-10')
    expect(v).toMatchObject({ kind: 'active', left: 248.2, nextDue: '2026-02-04' })
  })
  it('past due once that date has gone by', () => {
    const v = layawayStatusView(base, null, '2026-02-16')
    expect(v).toMatchObject({ kind: 'past_due', nextDue: '2026-02-04', daysLate: 12 })
  })
  it('custom schedule: the final date', () => {
    const v = layawayStatusView({ ...base, schedule_kind: 'custom' }, null, '2026-01-10')
    expect(v).toMatchObject({ kind: 'active', nextDue: '2026-04-05' })
  })
  it('completed and cancelled', () => {
    expect(layawayStatusView({ ...base, status: 'completed' }, '2026-12-07T19:12:05Z', '2026-12-07')).toEqual({
      kind: 'completed', total: 278.2, lastPaymentAt: '2026-12-07T19:12:05Z',
    })
    expect(layawayStatusView({ ...base, status: 'cancelled', cancelled_at: 'x' }, null, '2026-12-07')).toEqual({ kind: 'cancelled', at: 'x' })
  })
})

describe('layawayItemMath', () => {
  const sale = { discount_amount: 0, tax_amount: 18.2, tax_rate: 0.07, tax_breakdown: null, tax_exempt: false, total: 278.2 }
  it('L-000048: $400 − $140 + 7% tax = $278.20', () => {
    const m = layawayItemMath([{ id: 'a', quantity: 1, unit_price: 400, line_discount: 140 }], sale)
    expect(m.lines).toEqual([{ id: 'a', gross: 400 }])
    expect(m.discount).toBe(140)
    expect(m.tax).toEqual([{ name: null, ratePct: '7', amount: 18.2 }])
    expect(m.reconciles).toBe(true)
  })
  it('tax by line when the sale kept a breakdown; no discount line', () => {
    const m = layawayItemMath([{ id: 'a', quantity: 2, unit_price: 50, line_discount: 0 }], {
      ...sale,
      tax_amount: 7.5,
      total: 107.5,
      tax_breakdown: [
        { name: 'FL', level: 'state', rate: 0.06, tax: 6, taxable: 100 },
        { name: 'County', level: 'county', rate: 0.015, tax: 1.5, taxable: 100 },
      ],
    })
    expect(m.discount).toBe(0)
    expect(m.tax.map((t) => [t.name, t.ratePct, t.amount])).toEqual([['FL', '6', 6], ['County', '1.5', 1.5]])
    expect(m.reconciles).toBe(true)
  })
  it('exempt: no tax line', () => {
    const m = layawayItemMath([{ id: 'a', quantity: 1, unit_price: 100, line_discount: 0 }], { ...sale, tax_amount: 0, tax_exempt: true, total: 100 })
    expect(m.tax).toEqual([])
    expect(m.exempt).toBe(true)
    expect(m.reconciles).toBe(true)
  })
})

describe('payments', () => {
  const p = (id: string, amount: number, at: string, method = 'cash', reverses = false) => ({
    id, amount, payment_method: method, occurred_at: at, reverses_occurred_at: null, reverses,
  })
  it('down payment = the first money in', () => {
    const rows = [p('c', 48.2, '2026-12-07'), p('a', 30, '2026-01-05'), p('b', 100, '2026-04-18')]
    expect(downPaymentId(rows, 30)).toBe('a')
    expect(downPaymentId(rows, 0)).toBeNull()
    expect(lastPaymentAt(rows)).toBe('2026-12-07')
  })
  it('cancellation: refund, store credit, moved; the rest is the fee', () => {
    expect(cancellationSummary([p('a', 100, '1'), p('r', -90, '2')], 100)).toEqual({ refunded: 90, toStoreCredit: 0, moved: 0, feeKept: 10 })
    expect(cancellationSummary([p('a', 60, '1'), p('s', -59, '2', 'store_credit')], 60)).toMatchObject({ toStoreCredit: 59, feeKept: 1 })
    // A voided payment's reversal is not where money went.
    expect(cancellationSummary([p('a', 50, '1'), p('v', -20, '2', 'cash', true)], 30)).toMatchObject({ refunded: 0, feeKept: 30 })
  })
  it('calendarDay', () => {
    expect(calendarDay('2026-02-04')).toBe('02/04/2026')
    expect(calendarDay(null)).toBe('')
  })
})
