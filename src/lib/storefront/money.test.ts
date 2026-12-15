import { describe, expect, it } from 'vitest'
import { dec4, dec4OrNull } from './money'

describe('dec4', () => {
  it('prints four decimals from numbers and numeric strings', () => {
    expect(dec4(1250)).toBe('1250.0000')
    expect(dec4(93.75)).toBe('93.7500')
    expect(dec4('93.7500')).toBe('93.7500')
    expect(dec4('0.1')).toBe('0.1000')
    expect(dec4(0)).toBe('0.0000')
    expect(dec4(3.2101)).toBe('3.2101')
    expect(dec4(-5.5)).toBe('-5.5000')
  })
  it('rounds float noise to the ten-thousandth', () => {
    expect(dec4(0.1 + 0.2)).toBe('0.3000')
    expect(dec4(1.23456)).toBe('1.2346')
  })
  it('refuses what is not a number', () => {
    expect(() => dec4('abc')).toThrow()
    expect(() => dec4(Number.NaN)).toThrow()
    expect(() => dec4(Number.POSITIVE_INFINITY)).toThrow()
  })
})

describe('dec4OrNull', () => {
  it('keeps null as null', () => {
    expect(dec4OrNull(null)).toBeNull()
    expect(dec4OrNull(undefined)).toBeNull()
    expect(dec4OrNull('2')).toBe('2.0000')
  })
})
