import { describe, expect, it } from 'vitest'
import { resendKeyAnswer, resendKeyShape } from './resend-key-shape'

describe('resendKeyAnswer', () => {
  it('2xx and a send-only key are good', () => {
    expect(resendKeyAnswer(200, '')).toBe('ok')
    expect(resendKeyAnswer(401, 'restricted_api_key')).toBe('ok')
  })
  it('429 and 5xx say nothing about the key: unreachable, never refused', () => {
    expect(resendKeyAnswer(429, 'rate_limit_exceeded')).toBe('unreachable')
    expect(resendKeyAnswer(429, '')).toBe('unreachable')
    expect(resendKeyAnswer(500, '')).toBe('unreachable')
    expect(resendKeyAnswer(503, '')).toBe('unreachable')
  })
  it('an unknown key is refused', () => {
    expect(resendKeyAnswer(401, 'validation_error')).toBe('refused')
    expect(resendKeyAnswer(403, '')).toBe('refused')
    expect(resendKeyAnswer(400, 'validation_error')).toBe('refused')
  })
})

describe('resendKeyShape', () => {
  it('takes a real-looking key', () => {
    expect(resendKeyShape('re_123456789_abcdefGHIJKLmnop')).toBe(true)
  })

  it("refuses the key's NAME, a dash or a space, and anything not re_", () => {
    expect(resendKeyShape("Sol — Eddy's Jewelers")).toBe(false)
    expect(resendKeyShape('re_abc—defghijk')).toBe(false)
    expect(resendKeyShape('re_abc defghijk')).toBe(false)
    expect(resendKeyShape('sk_live_123456789')).toBe(false)
    expect(resendKeyShape('re_short')).toBe(false)
    expect(resendKeyShape('')).toBe(false)
  })
})
