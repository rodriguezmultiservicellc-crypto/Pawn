import { describe, expect, it } from 'vitest'
import { parsePrincipal, readPrincipalAnswer } from './principal-change'

describe('parsePrincipal', () => {
  it('takes dollars and cents as typed', () => {
    expect(parsePrincipal('200')).toBe(200)
    expect(parsePrincipal(' $1,200.50 ')).toBe(1200.5)
    expect(parsePrincipal('0.99')).toBe(0.99)
  })
  it('refuses zero, fractions of a cent, negatives and words', () => {
    for (const bad of ['0', '0.00', '200.005', '-5', 'abc', '', '1e3', '123456789']) expect(parsePrincipal(bad), bad).toBeNull()
  })
})

describe('readPrincipalAnswer', () => {
  it('reads ok, a plain refusal and one with its detail', () => {
    expect(readPrincipalAnswer('ok')).toEqual({ ok: true })
    expect(readPrincipalAnswer('sent_to_police')).toEqual({ ok: false, code: 'sent_to_police', detail: null })
    expect(readPrincipalAnswer('below_min:25.00')).toEqual({ ok: false, code: 'below_min', detail: '25.00' })
    expect(readPrincipalAnswer('rate_cap:0.2500')).toEqual({ ok: false, code: 'rate_cap', detail: '0.2500' })
  })
  it('an unknown answer is never ok', () => {
    expect(readPrincipalAnswer('surprise').ok).toBe(false)
  })
})
