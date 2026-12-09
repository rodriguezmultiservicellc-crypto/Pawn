import { describe, expect, it } from 'vitest'
import { confirmFallback, confirmLanding, confirmTypeOf } from './confirm-landing'

describe('confirmLanding', () => {
  it('takes the next of the pages that used to receive the token', () => {
    expect(confirmLanding('https://app.soljewelrysuite.com/auth/callback?next=/set-password', '/')).toBe('/set-password')
    expect(confirmLanding('https://pawn-three.vercel.app/magic-link?next=%2Fportal%2Floans', '/')).toBe('/portal/loans')
    expect(confirmLanding('https://app.soljewelrysuite.com/login?next=/dashboard', '/')).toBe('/dashboard')
  })

  it('keeps any other path, never another site', () => {
    expect(confirmLanding('https://app.soljewelrysuite.com/portal/claim/abc?x=1', '/')).toBe('/portal/claim/abc?x=1')
    expect(confirmLanding('https://evil.example/steal', '/')).toBe('/steal')
    expect(confirmLanding('https://app.soljewelrysuite.com/magic-link?next=//evil.example', '/x')).toBe('/x')
    expect(confirmLanding('https://app.soljewelrysuite.com/magic-link', '/x')).toBe('/x')
    expect(confirmLanding('', '/x')).toBe('/x')
    expect(confirmLanding(null, '/x')).toBe('/x')
  })

  it('accepts only the sign-in link types', () => {
    expect(confirmTypeOf('recovery')).toBe('recovery')
    expect(confirmTypeOf('admin')).toBeNull()
    expect(confirmFallback('recovery')).toBe('/set-password')
    expect(confirmFallback('magiclink')).toBe('/')
  })
})
