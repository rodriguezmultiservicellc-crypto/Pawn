import { describe, expect, it } from 'vitest'
import { chargeMatchesPayment, loanReaderRequestSchema, pollFromRow } from './reader-charge'

describe('chargeMatchesPayment', () => {
  it('accepts the exact amount in cents', () => {
    expect(chargeMatchesPayment('437.5000', { amount: 43750 })).toBe(true)
    expect(chargeMatchesPayment(1.08, { amount: 108, amount_details: { tip: { amount: null } } })).toBe(true)
    expect(chargeMatchesPayment(1.08, { amount: 108, amount_details: { tip: { amount: 0 } } })).toBe(true)
  })
  it('refuses any other amount', () => {
    expect(chargeMatchesPayment(1.08, { amount: 107 })).toBe(false)
    expect(chargeMatchesPayment(1.08, { amount: 109 })).toBe(false)
    expect(chargeMatchesPayment(1.08, { amount: null })).toBe(false)
    expect(chargeMatchesPayment(0, { amount: 0 })).toBe(false)
  })
  it('refuses a tip — a ticket payment never asks for one', () => {
    expect(chargeMatchesPayment(10, { amount: 1200, amount_details: { tip: { amount: 200 } } })).toBe(false)
  })
})

describe('pollFromRow', () => {
  const base = { booked_loan_event_id: null, booked_payment_group_id: null, error: null, card_last4: null }
  it('maps finished rows and leaves pending to Stripe', () => {
    expect(pollFromRow({ ...base, status: 'pending' })).toBeNull()
    expect(pollFromRow({ ...base, status: 'booking' })).toEqual({ state: 'waiting' })
    expect(pollFromRow({ ...base, status: 'canceled' })).toEqual({ state: 'canceled' })
    expect(pollFromRow({ ...base, status: 'booked', booked_loan_event_id: 'e1', card_last4: '4242' })).toEqual({
      state: 'approved', booked: true, loanEventId: 'e1', groupId: null, error: null, cardLast4: '4242',
    })
    expect(pollFromRow({ ...base, status: 'not_booked', error: 'payoff_exceeded' })).toEqual({
      state: 'approved', booked: false, loanEventId: null, groupId: null, error: 'payoff_exceeded', cardLast4: null,
    })
  })
})

describe('loanReaderRequestSchema', () => {
  it('takes periods, an optional date and notes', () => {
    expect(loanReaderRequestSchema.parse({ periods: 1, new_due_date: null, notes: null }).periods).toBe(1)
    expect(loanReaderRequestSchema.safeParse({ periods: -1, new_due_date: null, notes: null }).success).toBe(false)
    expect(loanReaderRequestSchema.safeParse({ periods: 0, new_due_date: '12/31/2026', notes: null }).success).toBe(false)
  })
})
