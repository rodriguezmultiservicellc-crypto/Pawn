import { describe, expect, it } from 'vitest'
import { resendKeyShape } from './resend-key-shape'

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
