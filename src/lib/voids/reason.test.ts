import { describe, expect, it } from 'vitest'
import { VOID_NO_REASON, voidReasonOptional, voidReasonOrDefault, voidReasonReady } from './reason'

describe('voidReasonOptional', () => {
  it('is optional when the shop does not ask, or the person may skip it', () => {
    expect(voidReasonOptional(false, false)).toBe(true)
    expect(voidReasonOptional(true, true)).toBe(true)
    expect(voidReasonOptional(true, false)).toBe(false)
  })
})

describe('voidReasonReady', () => {
  it('needs the minimum when the reason is required', () => {
    expect(voidReasonReady('', false, 10)).toBe(false)
    expect(voidReasonReady('too short', false, 10)).toBe(false)
    expect(voidReasonReady('customer changed mind', false, 10)).toBe(true)
  })
  it('allows empty when optional, but a typed reason still meets the minimum', () => {
    expect(voidReasonReady('   ', true, 10)).toBe(true)
    expect(voidReasonReady('dup', true, 10)).toBe(false)
    expect(voidReasonReady('rung twice by mistake', true, 10)).toBe(true)
  })
})

describe('voidReasonOrDefault', () => {
  it('keeps what was typed', () => {
    expect(voidReasonOrDefault('  rung twice  ', true)).toBe('rung twice')
  })
  it('fills "No reason given" only when optional', () => {
    expect(voidReasonOrDefault('', true)).toBe(VOID_NO_REASON)
    expect(voidReasonOrDefault(null, true)).toBe(VOID_NO_REASON)
    expect(voidReasonOrDefault('', false)).toBeNull()
  })
})
