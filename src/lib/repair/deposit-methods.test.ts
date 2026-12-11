import { describe, expect, it } from 'vitest'
import { depositMethodOf, readIntakeDeposit } from './deposit-methods'

describe('readIntakeDeposit', () => {
  it('empty or zero is no deposit', () => {
    expect(readIntakeDeposit('', 100)).toEqual({ kind: 'none' })
    expect(readIntakeDeposit('  ', null)).toEqual({ kind: 'none' })
    expect(readIntakeDeposit('0', 100)).toEqual({ kind: 'none' })
    expect(readIntakeDeposit('0.00', 100)).toEqual({ kind: 'none' })
    expect(readIntakeDeposit(null, 100)).toEqual({ kind: 'none' })
  })

  it('an amount in dollars and cents', () => {
    expect(readIntakeDeposit('20', 100)).toEqual({ kind: 'deposit', amount: 20 })
    expect(readIntakeDeposit(' 20.50 ', 100)).toEqual({ kind: 'deposit', amount: 20.5 })
    expect(readIntakeDeposit('100', 100)).toEqual({ kind: 'deposit', amount: 100 })
  })

  it('refuses what is not an amount', () => {
    for (const bad of ['-5', '20.555', 'abc', '1e3', '$20', '20,00']) {
      expect(readIntakeDeposit(bad, 100)).toEqual({ kind: 'invalid' })
    }
  })

  it('never more than the items total, when there is one', () => {
    expect(readIntakeDeposit('100.01', 100)).toEqual({ kind: 'over' })
    // Not every item priced yet: no total to compare with.
    expect(readIntakeDeposit('500', null)).toEqual({ kind: 'deposit', amount: 500 })
  })
})

describe('depositMethodOf', () => {
  it('keeps a known way, else cash', () => {
    expect(depositMethodOf('card')).toBe('card')
    expect(depositMethodOf('transfer')).toBe('cash')
    expect(depositMethodOf(undefined)).toBe('cash')
  })
})
