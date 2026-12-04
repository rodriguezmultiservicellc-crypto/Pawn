import { afterEach, describe, expect, it, vi } from 'vitest'
import { shortDate, shortDateTime } from './money'

const NY = 'America/New_York'

describe('shortDate', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('shows a bare date as that calendar day whatever the machine or shop timezone', () => {
    // The bug: in a US timezone "2026-08-22" printed as 8/21/2026.
    for (const tz of ['America/New_York', 'America/Los_Angeles', 'UTC', 'Asia/Tokyo']) {
      vi.stubEnv('TZ', tz)
      expect(shortDate('2026-08-22', tz), tz).toBe('8/22/2026')
      expect(shortDate('2026-08-22', NY), tz).toBe('8/22/2026')
    }
  })

  it('shows a timestamp as the SHOP’s day, not the machine’s', () => {
    // 01:30 UTC on Nov 1 is still Oct 31 in New York.
    const iso = '2026-11-01T01:30:00.000Z'
    expect(shortDate(iso, NY)).toBe('10/31/2026')
    expect(shortDate(iso, 'UTC')).toBe('11/1/2026')
  })

  it('is a dash for nothing or nonsense', () => {
    expect(shortDate(null, NY)).toBe('—')
    expect(shortDate('', NY)).toBe('—')
    expect(shortDate('not a date', NY)).toBe('—')
  })
})

describe('shortDateTime', () => {
  it('prints the moment in the shop’s timezone, the same on any machine', () => {
    const iso = '2026-10-31T17:10:05.000Z'
    for (const tz of ['UTC', 'Asia/Tokyo']) {
      vi.stubEnv('TZ', tz)
      expect(shortDateTime(iso, NY), tz).toBe('10/31/2026 1:10 PM')
    }
    vi.unstubAllEnvs()
  })

  it('is a dash for nothing or nonsense', () => {
    expect(shortDateTime(null, NY)).toBe('—')
    expect(shortDateTime('nope', NY)).toBe('—')
  })
})
