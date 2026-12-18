import { describe, expect, it } from 'vitest'
import { decimalHours, hoursText, isForgotten, minutesInside, timeclockErrorCode, weekHours, weekOf } from './timeclock'

const TZ = 'America/New_York'

describe('weekOf', () => {
  it('starts on the store day', () => {
    expect(weekOf('2026-12-19', 1)).toEqual({ from: '2026-12-14', to: '2026-12-20' }) // Saturday, Monday weeks
    expect(weekOf('2026-12-19', 0)).toEqual({ from: '2026-12-13', to: '2026-12-19' })
    expect(weekOf('2026-12-14', 1).from).toBe('2026-12-14')
  })
})

describe('hours', () => {
  const shift = (inAt: string, outAt: string | null, user = 'a') => ({ user_id: user, clock_in_at: inAt, clock_out_at: outAt })
  it('counts minutes inside the week only', () => {
    expect(minutesInside(shift('2026-12-14T04:00:00Z', '2026-12-14T06:00:00Z'), '2026-12-14T05:00:00Z', '2026-12-21T05:00:00Z', '2026-12-19T00:00:00Z')).toBe(60)
  })
  it('splits overtime past 40 hours', () => {
    const shifts = Array.from({ length: 5 }, (_, i) => shift(`2026-12-1${4 + i}T13:00:00Z`, `2026-12-1${4 + i}T22:30:00Z`)) // 9.5 h × 5 = 47.5 h
    const [h] = weekHours(shifts, { from: '2026-12-14', to: '2026-12-20' }, TZ, '2026-12-20T00:00:00Z')
    expect(h.minutes).toBe(2850)
    expect(h.regular).toBe(2400)
    expect(h.overtime).toBe(450)
  })
  it('an open shift counts up to now and is marked', () => {
    const [h] = weekHours([shift('2026-12-19T14:00:00Z', null)], { from: '2026-12-14', to: '2026-12-20' }, TZ, '2026-12-19T16:30:00Z')
    expect(h).toMatchObject({ minutes: 150, open: true })
  })
  it('voided shifts do not count', () => {
    expect(weekHours([{ ...shift('2026-12-15T14:00:00Z', '2026-12-15T15:00:00Z'), voided_at: 'x' }], { from: '2026-12-14', to: '2026-12-20' }, TZ, '2026-12-20T00:00:00Z')).toEqual([])
  })
  it('a forgotten clock-out is open from before today', () => {
    expect(isForgotten(shift('2026-12-18T14:00:00Z', null), '2026-12-19', TZ)).toBe(true)
    expect(isForgotten(shift('2026-12-19T14:00:00Z', null), '2026-12-19', TZ)).toBe(false)
    expect(isForgotten(shift('2026-12-18T14:00:00Z', '2026-12-18T20:00:00Z'), '2026-12-19', TZ)).toBe(false)
  })
  it('formats hours', () => {
    expect(hoursText(465)).toBe('7:45')
    expect(decimalHours(465)).toBe(7.75)
  })
  it('maps database refusals', () => {
    expect(timeclockErrorCode('timeclock_too_soon')).toBe('timeclock_too_soon')
    expect(timeclockErrorCode('boom')).toBe('failed')
  })
})
