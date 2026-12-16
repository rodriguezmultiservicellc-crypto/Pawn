import { describe, expect, it } from 'vitest'
import { confirmErrorPath, confirmLanding } from '@/lib/auth/confirm-landing'
import { hashedTokenOf, portalEmailLink } from './sign-in-link'

describe('portalEmailLink', () => {
  it('points at /auth/confirm on the given address, with the landing as next', () => {
    const link = portalEmailLink({
      origin: 'https://account.eddysjewelers.com/',
      tokenHash: 'abc123',
      type: 'magiclink',
      next: '/api/portal/sign-in-bridge',
    })
    expect(link).toBe('https://account.eddysjewelers.com/auth/confirm?token_hash=abc123&type=magiclink&next=%2Fapi%2Fportal%2Fsign-in-bridge')
    // /auth/confirm lands on that path, on the same host.
    const next = new URL(link).searchParams.get('next')
    expect(confirmLanding(next, '/')).toBe('/api/portal/sign-in-bridge')
  })
  it('keeps the ?shop= of the bridge and the invite claim path', () => {
    const a = portalEmailLink({ origin: 'https://app.soljewelrysuite.com', tokenHash: 't', type: 'magiclink', next: '/api/portal/sign-in-bridge?shop=eddys' })
    expect(confirmLanding(new URL(a).searchParams.get('next'), '/')).toBe('/api/portal/sign-in-bridge?shop=eddys')
    const b = portalEmailLink({ origin: 'https://app.soljewelrysuite.com', tokenHash: 't', type: 'invite', next: '/portal/claim/xyz' })
    expect(new URL(b).searchParams.get('type')).toBe('invite')
    expect(confirmLanding(new URL(b).searchParams.get('next'), '/')).toBe('/portal/claim/xyz')
  })
  it('never a supabase.co link', () => {
    expect(portalEmailLink({ origin: 'https://app.soljewelrysuite.com', tokenHash: 't', type: 'magiclink', next: '/x' })).not.toContain('supabase')
  })
})

describe('hashedTokenOf', () => {
  it('reads generateLink()s hashed token', () => {
    expect(hashedTokenOf({ data: { properties: { hashed_token: 'h1' } } })).toBe('h1')
    expect(hashedTokenOf({ data: { data: { properties: { hashed_token: 'h2' } } } })).toBe('h2')
    expect(hashedTokenOf({ data: { properties: {} } })).toBeNull()
    expect(hashedTokenOf(null)).toBeNull()
  })
})

describe('confirmErrorPath', () => {
  it('a portal link that failed goes back to the PORTAL sign-in (the staff /login is not on a portal host)', () => {
    expect(confirmErrorPath('/api/portal/sign-in-bridge?shop=eddys')).toBe('/portal/login?error=session_expired')
    expect(confirmErrorPath('/portal/claim/abc')).toBe('/portal/login?error=session_expired')
    expect(confirmErrorPath('https://evil.example/portal/x')).toBe('/portal/login?error=session_expired')
  })
  it('anything else: the staff sign-in, as before', () => {
    expect(confirmErrorPath('/dashboard')).toBe('/login?error=link_expired')
    expect(confirmErrorPath(null)).toBe('/login?error=link_expired')
    expect(confirmErrorPath('/portalx')).toBe('/login?error=link_expired')
    // Only the PATH counts (like confirmLanding): another host is never landed on.
    expect(confirmErrorPath('//evil.example/dashboard')).toBe('/login?error=link_expired')
  })
})
