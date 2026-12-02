import { describe, expect, it } from 'vitest'
import { cashApplied, cashChange, moneyCents } from './cash-change'

describe('moneyCents', () => {
  it('reads money as whole cents', () => {
    expect(moneyCents('440')).toBe(44000)
    expect(moneyCents('437.50')).toBe(43750)
    expect(moneyCents(' $1,200.5 ')).toBe(120050)
    expect(moneyCents('.25')).toBe(25)
    expect(moneyCents('0.1')).toBe(10)
  })

  it('is NaN for blank or not money', () => {
    for (const s of ['', ' ', '.', 'abc', '1.234', '-5', '1e3']) expect(moneyCents(s)).toBeNaN()
  })
})

describe('cashApplied', () => {
  it('applies what is owed when the customer hands over more', () => {
    expect(cashApplied(44000, 43750)).toBe(43750) // the 2026-12-02 layaway
  })

  it('applies all of it when it is less than what is owed', () => {
    expect(cashApplied(20000, 43750)).toBe(20000)
  })

  it('applies nothing for no cash', () => {
    expect(cashApplied(NaN, 43750)).toBe(0)
    expect(cashApplied(0, 43750)).toBe(0)
  })
})

describe('cashChange', () => {
  it('gives the change', () => {
    expect(cashChange(44000, 43750)).toEqual({ changeCents: 250, shortCents: 0 })
    expect(cashChange(10000, 10000)).toEqual({ changeCents: 0, shortCents: 0 })
  })

  it('says how short the cash is', () => {
    expect(cashChange(40000, 43750)).toEqual({ changeCents: 0, shortCents: 3750 })
  })

  it('is cent-exact where floats are not (0.1 + 0.2)', () => {
    expect(cashChange(moneyCents('0.30'), moneyCents('0.1') + moneyCents('0.2'))).toEqual({ changeCents: 0, shortCents: 0 })
  })
})
