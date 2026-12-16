import { describe, expect, it } from 'vitest'
import { amountToCents, centsForInterval, formatAddonCents } from './addon-money'

describe('amountToCents', () => {
  it('turns whole cents into integer cents with string math', () => {
    expect(amountToCents(12.34)).toBe(1234)
    expect(amountToCents('12.3400')).toBe(1234)
    expect(amountToCents('12.3')).toBe(1230)
    expect(amountToCents(5)).toBe(500)
    expect(amountToCents('0')).toBe(0)
    expect(amountToCents(0.29)).toBe(29)
    expect(amountToCents(19.99)).toBe(1999)
  })

  it('refuses part of a cent, negatives and junk — never rounds', () => {
    expect(amountToCents(12.345)).toBeNull()
    expect(amountToCents('12.345')).toBeNull()
    expect(amountToCents('12.3401')).toBeNull()
    expect(amountToCents(0.1 + 0.2)).toBeNull()
    expect(amountToCents(-1)).toBeNull()
    expect(amountToCents('abc')).toBeNull()
    expect(amountToCents('')).toBeNull()
    expect(amountToCents(null)).toBeNull()
    expect(amountToCents(undefined)).toBeNull()
    expect(amountToCents(Number.NaN)).toBeNull()
    expect(amountToCents(Number.POSITIVE_INFINITY)).toBeNull()
    expect(amountToCents('1e3')).toBeNull()
  })

  it('yearly = 12 × monthly', () => {
    expect(centsForInterval(1999, 'month')).toBe(1999)
    expect(centsForInterval(1999, 'year')).toBe(23988)
  })

  it('formats dollars', () => {
    expect(formatAddonCents(1234)).toBe('$12.34')
    expect(formatAddonCents(2000)).toBe('$20')
    expect(formatAddonCents(123456)).toBe('$1,234.56')
    expect(formatAddonCents(5)).toBe('$0.05')
  })
})
