import { describe, expect, it } from 'vitest'
import { allocateOldestFirst, dueDateFor, dueSoon, invoiceBalance, invoiceStatus, summarizeOwed, owesNothing } from './payables'

describe('dueDateFor', () => {
  it('net N days from the day received; due on receipt = that day', () => {
    expect(dueDateFor('2026-11-29', 'net', 30)).toBe('2026-12-29')
    expect(dueDateFor('2026-11-29', 'due_on_receipt', null)).toBe('2026-11-29')
  })
})

describe('invoiceStatus', () => {
  const today = '2026-11-29'
  it('paid, open, partial, overdue', () => {
    expect(invoiceStatus({ total: 100, paid: 100, dueOn: '2026-11-01' }, today)).toBe('paid')
    expect(invoiceStatus({ total: 100, paid: 0, dueOn: '2026-12-29' }, today)).toBe('open')
    expect(invoiceStatus({ total: 100, paid: 40, dueOn: '2026-12-29' }, today)).toBe('partial')
    expect(invoiceStatus({ total: 100, paid: 40, dueOn: '2026-11-28' }, today)).toBe('overdue')
    // Due today is not overdue yet.
    expect(invoiceStatus({ total: 100, paid: 0, dueOn: today }, today)).toBe('open')
  })
  it('balance in cents, never below 0', () => {
    expect(invoiceBalance(50470, 20000.01)).toBe(30469.99)
    expect(invoiceBalance(10, 10)).toBe(0)
  })
})

describe('summarizeOwed', () => {
  it('adds up what is left, overdue apart, per vendor', () => {
    const s = summarizeOwed(
      [
        { vendorId: 'v1', total: 50470, paid: 20000, dueOn: '2026-11-20' },
        { vendorId: 'v1', total: 100, paid: 100, dueOn: '2026-11-01' },
        { vendorId: 'v2', total: 250.5, paid: 0, dueOn: '2026-12-29' },
      ],
      '2026-11-29',
    )
    expect(s.all).toEqual({ owed: 30720.5, overdue: 30470, openCount: 2, overdueCount: 1 })
    expect(s.byVendor.v2).toEqual({ owed: 250.5, overdue: 0, openCount: 1, overdueCount: 0 })
    expect(s.byVendor.v1.owed).toBe(30470)
  })
})

describe('allocateOldestFirst', () => {
  const invoices = [
    { id: 'a', balance: 1000 },
    { id: 'b', balance: 250.5 },
    { id: 'c', balance: 400 },
  ]
  it('pays the oldest first, each up to its balance', () => {
    expect(allocateOldestFirst(1100, invoices)).toEqual({
      allocations: [
        { receiptId: 'a', amount: 1000 },
        { receiptId: 'b', amount: 100 },
      ],
      left: 0,
    })
  })
  it('what is more than owed is left over', () => {
    expect(allocateOldestFirst(2000, invoices).left).toBe(349.5)
  })
})

describe('a voided invoice (patches/0220)', () => {
  it('owes nothing, shows Voided, and is left out of what is owed', async () => {
    const { invoiceBalance, invoiceStatus, summarizeOwed } = await import('./payables')
    expect(invoiceBalance(50, 0, true)).toBe(0)
    expect(invoiceBalance(50, 0)).toBe(50)
    expect(invoiceStatus({ total: 50, paid: 0, dueOn: '2026-01-01', voided: true }, '2026-12-09')).toBe('voided')
    const s = summarizeOwed(
      [
        { vendorId: 'qg', total: 50, paid: 0, dueOn: '2026-12-09', voided: true },
        { vendorId: 'qg', total: 30, paid: 0, dueOn: '2026-12-09' },
      ],
      '2026-12-10',
    )
    expect(s.all).toEqual({ owed: 30, overdue: 30, openCount: 1, overdueCount: 1 })
  })
})

describe('owesNothing / memo receipts (patches/0328)', () => {
  it('a voided or memo receipt owes nothing', () => {
    expect(owesNothing({ voided_at: null, on_memo: false })).toBe(false)
    expect(owesNothing({ voided_at: '2026-12-19', on_memo: false })).toBe(true)
    expect(owesNothing({ voided_at: null, on_memo: true })).toBe(true)
  })
  it('a memo receipt shows as memo, not owed', () => {
    expect(invoiceStatus({ total: 500, paid: 0, dueOn: '2026-12-01', memo: true }, '2026-12-19')).toBe('memo')
    expect(summarizeOwed([{ vendorId: 'v', total: 500, paid: 0, dueOn: '2026-12-01', voided: true }], '2026-12-19').all.owed).toBe(0)
  })
})

describe('dueSoon', () => {
  const bills = [
    { total: 100, paid: 0, dueOn: '2026-12-19' }, // today
    { total: 50.5, paid: 0.5, dueOn: '2026-12-26' }, // day 7
    { total: 70, paid: 0, dueOn: '2026-12-27' }, // day 8: later
    { total: 30, paid: 0, dueOn: '2026-12-18' }, // overdue, not "soon"
    { total: 40, paid: 40, dueOn: '2026-12-20' }, // paid
    { total: 60, paid: 0, dueOn: '2026-12-20', voided: true },
  ]
  it('counts only what is left, due today through 7 days', () => {
    expect(dueSoon(bills, '2026-12-19')).toEqual({ amount: 150, count: 2 })
  })
})
