import { describe, expect, it } from 'vitest'
import { CALC_ROWS, calcBuyRatePct, calcValue, parseAmount } from './calculator'

const SPOT = 3537.9

describe('calcBuyRatePct', () => {
  // Eddy's Jewelers' pay rates (2026-11-29): 10-22K 80%, 24K / fine 90%.
  const pay = { 'gold::10k': 0.8, 'gold::14k': 0.8, 'gold::18k': 0.8, 'gold::22k': 0.8, 'gold::pure_24k': 0.9 }
  const rate = (metal: 'gold' | 'silver' | 'platinum', key: string) =>
    calcBuyRatePct(metal, CALC_ROWS[metal].find((r) => r.key === key)!, pay)

  it('each gold row takes the rate of the bucket a buy of it is priced from', () => {
    expect(rate('gold', 'k9')).toBe(80) // 10k bucket
    expect(rate('gold', 'k12')).toBe(80) // 14k
    expect(rate('gold', 'k16')).toBe(80) // 18k
    expect(rate('gold', 'coin900')).toBe(80) // 22k
    expect(rate('gold', 'k24')).toBe(90) // 0.999 → pure_24k
  })
  it('a bucket with no rate set is 100%', () => {
    expect(rate('silver', 's925')).toBe(100)
    expect(rate('platinum', 'p950')).toBe(100)
    expect(calcBuyRatePct('silver', CALC_ROWS.silver[0], { 'silver::sterling_925': 0.7 })).toBe(70)
  })
})

describe('calcValue', () => {
  it('1 oz t at 100% matches a counter karat table', () => {
    const row = (k: string) => CALC_ROWS.gold.find((r) => r.key === k)!.fineness
    expect(calcValue(1, 'ozt', SPOT, row('k14'), 100)).toBe(2063.78)
    expect(calcValue(1, 'ozt', SPOT, row('k18'), 100)).toBe(2653.43)
    expect(calcValue(1, 'ozt', SPOT, row('coin900'), 100)).toBe(3184.11)
  })
  it('converts grams and pennyweight through troy ounces', () => {
    // 31.1034768 g = 20 dwt = 1 oz t
    expect(calcValue(31.1034768, 'g', SPOT, 1, 100)).toBe(3537.9)
    expect(calcValue(20, 'dwt', SPOT, 1, 100)).toBe(3537.9)
  })
  it('applies the percent of market value', () => {
    expect(calcValue(1, 'ozt', 1000, 1, 90)).toBe(900)
    expect(calcValue(1, 'ozt', 1000, 1, 0)).toBe(0)
  })
  it('is null when weight, spot or percent is missing', () => {
    expect(calcValue(null, 'ozt', SPOT, 1, 100)).toBeNull()
    expect(calcValue(1, 'ozt', null, 1, 100)).toBeNull()
    expect(calcValue(1, 'ozt', SPOT, 1, null)).toBeNull()
  })
})

describe('parseAmount', () => {
  it('accepts zero and decimals, refuses blank, junk and negatives', () => {
    expect(parseAmount('2.5')).toBe(2.5)
    expect(parseAmount('0')).toBe(0)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('-1')).toBeNull()
  })
})
