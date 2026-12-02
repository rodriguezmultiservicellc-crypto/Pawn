import { describe, expect, it } from 'vitest'
import { addPeriods, change, priorRange, ZERO_PERIOD } from './compare'

describe('priorRange', () => {
  it('the same number of days, ending the day before', () => {
    expect(priorRange('2026-12-01', '2026-12-15')).toEqual({ from: '2026-11-16', to: '2026-11-30' })
    expect(priorRange('2026-12-01', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' })
    expect(priorRange('2026-03-01', '2026-03-31')).toEqual({ from: '2026-01-29', to: '2026-02-28' })
  })
})

describe('change', () => {
  it('a fraction of the prior; nothing to compare with = null', () => {
    expect(change(150, 100)).toBe(0.5)
    expect(change(50, 100)).toBe(-0.5)
    expect(change(10, 0)).toBeNull()
    expect(change(-50, -100)).toBe(0.5)
  })
})

describe('addPeriods', () => {
  it('adds every metric', () => {
    const one = { ...ZERO_PERIOD, salesNet: 10.5, pawnsCount: 2 }
    expect(addPeriods(one, one)).toEqual({ ...ZERO_PERIOD, salesNet: 21, pawnsCount: 4 })
  })
})
