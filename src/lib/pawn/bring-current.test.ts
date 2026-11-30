import { describe, expect, test } from 'vitest'
import { bringCurrent, monthsText, type BringCurrentLoan } from './bring-current'

// Eddy's Jewelers: the first month charged in full, then by the day.
const loan: BringCurrentLoan = {
  principal: 100,
  monthlyRate: 0.2,
  minMonthlyCharge: null,
  issueDate: '2026-01-01',
  dueDate: '2026-01-31',
  events: [],
  charge: { fullPeriods: 1, periodDays: 30, timezone: 'America/New_York' },
}

describe('bringCurrent — what a reminder asks to keep the loan', () => {
  test('not late yet: one month of interest', () => {
    expect(bringCurrent(loan, '2026-01-24')).toEqual({ months: 1, amount: 20 })
    expect(bringCurrent(loan, '2026-01-31')).toEqual({ months: 1, amount: 20 })
  })

  test('a few days late: still one month', () => {
    expect(bringCurrent(loan, '2026-02-08')).toEqual({ months: 1, amount: 20 })
  })

  test('more than a month late: every month it takes, added up', () => {
    expect(bringCurrent(loan, '2026-03-05')).toEqual({ months: 2, amount: 40 })
    expect(bringCurrent(loan, '2026-04-10')).toEqual({ months: 3, amount: 60 })
  })

  test('interest already paid counts', () => {
    const paid: BringCurrentLoan = {
      ...loan,
      events: [
        {
          id: 'e1',
          reverses_event_id: null,
          principal_paid: 0,
          interest_paid: 15,
          fees_paid: 0,
          interest_waived: 0,
          occurred_at: '2026-01-20T15:00:00Z',
        },
      ],
    }
    expect(bringCurrent(paid, '2026-01-24')).toEqual({ months: 1, amount: 5 })
  })
})

describe('monthsText', () => {
  test('one and many, both languages', () => {
    expect(monthsText(1, 'en')).toBe('1 month')
    expect(monthsText(3, 'en')).toBe('3 months')
    expect(monthsText(1, 'es')).toBe('1 mes')
    expect(monthsText(2, 'es')).toBe('2 meses')
  })
})
