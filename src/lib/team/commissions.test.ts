import { describe, expect, it } from 'vitest'
import { commissionCategories, commissionTotals, commissionsWho, percentToRate, rateToPercent } from './commissions'

describe('rates', () => {
  it('reads a percent', () => {
    expect(percentToRate('5')).toBe(0.05)
    expect(percentToRate(' 2.5% ')).toBe(0.025)
    expect(percentToRate('')).toBeNull()
    expect(percentToRate('2.555')).toBe('bad')
    expect(percentToRate('101')).toBe('bad')
    expect(percentToRate('abc')).toBe('bad')
  })
  it('shows a rate', () => {
    expect(rateToPercent(0.025)).toBe('2.5')
    expect(rateToPercent(null)).toBe('')
  })
  it('categories include repair and other', () => {
    expect(commissionCategories()).toEqual(expect.arrayContaining(['ring', 'repair', 'other']))
  })
})

describe('commissionTotals', () => {
  it('adds earnings and take-backs per person in cents', () => {
    const t = commissionTotals([
      { user_id: 'a', amount: 0.1, basis: 2, reason: 'earned' },
      { user_id: 'a', amount: 0.2, basis: 4, reason: 'earned' },
      { user_id: 'a', amount: -0.1, basis: -2, reason: 'returned' },
      { user_id: 'b', amount: 5, basis: 100, reason: 'earned' },
    ])
    expect(t[0]).toMatchObject({ user_id: 'b', net: 5 })
    expect(t[1]).toMatchObject({ user_id: 'a', earned: 0.3, takenBack: -0.1, net: 0.2, basis: 4, lines: 3 })
  })
})

describe('commissionsWho', () => {
  const me = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  it('without "all" you only see your own', () => expect(commissionsWho('all', { userId: me, canAll: false })).toBe(me))
  it('with "all" everyone by default', () => {
    expect(commissionsWho(null, { userId: me, canAll: true })).toBe('all')
    expect(commissionsWho('me', { userId: me, canAll: true })).toBe(me)
  })
})
