import { describe, expect, it } from 'vitest'
import { daysBetween, followUpBucket, leadStats } from './model'

describe('leadStats', () => {
  it('counts each kind, the touches, the last contact and the flyer dates', () => {
    const s = leadStats([
      { kind: 'call', occurred_at: '2026-11-03T15:00:00Z' },
      { kind: 'call', occurred_at: '2026-11-10T15:00:00Z' },
      { kind: 'flyer', occurred_at: '2026-11-05T12:00:00Z' },
      { kind: 'mailer', occurred_at: '2026-11-01T12:00:00Z' },
      { kind: 'note', occurred_at: '2026-11-20T12:00:00Z' },
      { kind: 'stage_change', occurred_at: '2026-11-21T12:00:00Z' },
      { kind: 'demo', occurred_at: '2026-11-12T12:00:00Z' },
      { kind: 'call', occurred_at: '2026-11-30T12:00:00Z', deleted_at: '2026-11-30T13:00:00Z' },
    ])
    expect(s).toEqual({
      calls: 2,
      emails: 0,
      texts: 0,
      flyers: 1,
      mailers: 1,
      visits: 0,
      meetings: 1,
      touches: 5,
      lastContactAt: '2026-11-12T12:00:00Z',
      flyerDates: ['2026-11-01', '2026-11-05'],
    })
  })

  it('has no last contact with only notes', () => {
    expect(leadStats([{ kind: 'note', occurred_at: '2026-11-01T00:00:00Z' }]).lastContactAt).toBeNull()
  })
})

describe('followUpBucket', () => {
  it('sorts a follow-up against today', () => {
    expect(followUpBucket('2026-11-30', '2026-12-01')).toBe('overdue')
    expect(followUpBucket('2026-12-01', '2026-12-01')).toBe('today')
    expect(followUpBucket('2026-12-05', '2026-12-01')).toBe('upcoming')
    expect(followUpBucket(null, '2026-12-01')).toBe('none')
  })
})

describe('daysBetween', () => {
  it('counts whole days', () => {
    expect(daysBetween('2026-11-28', '2026-12-01')).toBe(3)
    expect(daysBetween('2026-12-01T23:00:00Z', '2026-12-01')).toBe(0)
  })
})
