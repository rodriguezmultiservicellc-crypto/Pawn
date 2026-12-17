import { describe, expect, it } from 'vitest'
import { cancelCountdown } from './cancel-countdown'

const sub = (over = {}) => ({
  cancel_at_period_end: true,
  status: 'active',
  current_period_end: '2027-01-10T15:00:00Z',
  trial_ends_at: null,
  ...over,
})
const NY = 'America/New_York'

describe('cancelCountdown', () => {
  it('counts the shop’s days to the day it ends', () => {
    expect(cancelCountdown(sub(), '2026-12-17', NY)).toEqual({ daysLeft: 24, endDay: '2027-01-10' })
    expect(cancelCountdown(sub(), '2027-01-09', NY)).toEqual({ daysLeft: 1, endDay: '2027-01-10' })
    expect(cancelCountdown(sub(), '2027-01-10', NY)).toEqual({ daysLeft: 0, endDay: '2027-01-10' })
  })
  it('the end day is the SHOP’s day, not UTC’s', () => {
    // 03:00 UTC on Jan 10 is still Jan 9 in New York.
    expect(cancelCountdown(sub({ current_period_end: '2027-01-10T03:00:00Z' }), '2027-01-08', NY)).toEqual({ daysLeft: 1, endDay: '2027-01-09' })
  })
  it('never negative (the webhook may be a little late)', () => {
    expect(cancelCountdown(sub(), '2027-01-12', NY)?.daysLeft).toBe(0)
  })
  it('a trial that was cancelled ends with the trial', () => {
    expect(cancelCountdown(sub({ status: 'trialing', current_period_end: null, trial_ends_at: '2026-12-20T20:00:00Z' }), '2026-12-17', NY)).toEqual({ daysLeft: 3, endDay: '2026-12-20' })
  })
  it('nothing when it is not cancelled, already ended, or has no end', () => {
    expect(cancelCountdown(sub({ cancel_at_period_end: false }), '2026-12-17', NY)).toBeNull()
    expect(cancelCountdown(sub({ status: 'cancelled' }), '2026-12-17', NY)).toBeNull()
    expect(cancelCountdown(sub({ current_period_end: null }), '2026-12-17', NY)).toBeNull()
    expect(cancelCountdown(null, '2026-12-17', NY)).toBeNull()
  })
})
