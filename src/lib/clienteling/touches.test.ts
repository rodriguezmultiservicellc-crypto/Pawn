import { describe, expect, it } from 'vitest'
import { TOUCH_KINDS, TOUCH_OUTCOMES, cleanTouch, followupOutcomeFrom, mayRemoveTouch } from './touches'

describe('cleanTouch', () => {
  it('takes a call or a visit with one of its own outcomes', () => {
    expect(cleanTouch({ kind: 'call', outcome: 'voicemail', body: '  left a message  ' })).toEqual({
      ok: true,
      value: { kind: 'call', outcome: 'voicemail', body: 'left a message' },
    })
    expect(cleanTouch({ kind: 'visit', outcome: 'came_in', body: '' })).toEqual({
      ok: true,
      value: { kind: 'visit', outcome: 'came_in', body: null },
    })
  })
  it('refuses a text or an email: those are written only by sending one', () => {
    expect(cleanTouch({ kind: 'text', outcome: 'sent', body: '' })).toEqual({ ok: false, error: 'bad_touch_kind' })
    expect(cleanTouch({ kind: 'email', outcome: 'sent', body: '' })).toEqual({ ok: false, error: 'bad_touch_kind' })
  })
  it('refuses an outcome of another kind', () => {
    expect(cleanTouch({ kind: 'call', outcome: 'came_in', body: '' })).toEqual({ ok: false, error: 'bad_outcome' })
    expect(cleanTouch({ kind: 'visit', outcome: 'reached', body: '' })).toEqual({ ok: false, error: 'bad_outcome' })
  })
  it('refuses notes past 2,000 characters', () => {
    expect(cleanTouch({ kind: 'call', outcome: 'reached', body: 'x'.repeat(2001) })).toEqual({ ok: false, error: 'touch_too_long' })
    expect(cleanTouch({ kind: 'call', outcome: 'reached', body: 'x'.repeat(2000) }).ok).toBe(true)
  })
  it('a text or an email went, was refused, or nobody knows; a call or a visit is never "unknown"', () => {
    expect(TOUCH_OUTCOMES.text).toEqual(['sent', 'failed', 'unknown'])
    expect(TOUCH_OUTCOMES.email).toEqual(['sent', 'failed', 'unknown'])
    expect((TOUCH_OUTCOMES.call as ReadonlyArray<string>).includes('unknown')).toBe(false)
    expect((TOUCH_OUTCOMES.visit as ReadonlyArray<string>).includes('unknown')).toBe(false)
    expect(cleanTouch({ kind: 'call', outcome: 'unknown', body: '' })).toEqual({ ok: false, error: 'bad_outcome' })
  })
  it('has outcomes for every kind', () => {
    for (const k of TOUCH_KINDS) expect(TOUCH_OUTCOMES[k].length).toBeGreaterThan(0)
  })
})

describe('mayRemoveTouch', () => {
  it('lets the person who logged a call or visit remove it, and a manager', () => {
    expect(mayRemoveTouch({ kind: 'call', byUser: 'me', userId: 'me', canManage: false })).toBe(true)
    expect(mayRemoveTouch({ kind: 'visit', byUser: 'ana', userId: 'me', canManage: true })).toBe(true)
    expect(mayRemoveTouch({ kind: 'call', byUser: 'ana', userId: 'me', canManage: false })).toBe(false)
  })
  it('never lets anyone remove a sent message', () => {
    expect(mayRemoveTouch({ kind: 'text', byUser: 'me', userId: 'me', canManage: true })).toBe(false)
    expect(mayRemoveTouch({ kind: 'email', byUser: 'me', userId: 'me', canManage: true })).toBe(false)
  })
})

describe('followupOutcomeFrom', () => {
  it('keeps short notes, cuts long ones to 300, and gives null for none', () => {
    expect(followupOutcomeFrom(null)).toBeNull()
    expect(followupOutcomeFrom('Coming Saturday')).toBe('Coming Saturday')
    const long = followupOutcomeFrom('y'.repeat(500))
    expect(long).toHaveLength(300)
    expect(long?.endsWith('…')).toBe(true)
  })
  it('cuts by character, never through the middle of an emoji', () => {
    // 298 letters, then emoji: the old cut at 299 UTF-16 units left half of the second one.
    const long = followupOutcomeFrom('y'.repeat(298) + '💍'.repeat(10))
    expect(Array.from(long ?? '')).toHaveLength(300)
    expect(long).toBe('y'.repeat(298) + '💍…')
    expect(long?.isWellFormed()).toBe(true)
    // 300 characters that are more than 300 UTF-16 units are kept whole (the database counts characters).
    const exact = '💍'.repeat(300)
    expect(followupOutcomeFrom(exact)).toBe(exact)
  })
})
