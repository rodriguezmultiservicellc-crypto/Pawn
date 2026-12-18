import { describe, expect, it } from 'vitest'
import {
  calendarRange,
  calendarWho,
  cleanAppointment,
  gridSpan,
  mayActOnAppointment,
  mayBookFor,
  reminderWords,
  shopClock,
  stepDate,
} from './appointments'

const TZ = 'America/New_York'
const base = { date: '2026-12-21', time: '14:30', minutes: 45, kind: 'consultation', title: ' Ring ', notes: '' }

describe('cleanAppointment', () => {
  it('stores the shop clock as an instant', () => {
    const r = cleanAppointment(base, TZ)
    expect(r.ok && r.value).toMatchObject({ starts_at: '2026-12-21T19:30:00.000Z', ends_at: '2026-12-21T20:15:00.000Z', title: 'Ring', notes: null })
  })
  it('follows daylight saving', () => {
    const r = cleanAppointment({ ...base, date: '2026-07-01' }, TZ)
    expect(r.ok && r.value.starts_at).toBe('2026-07-01T18:30:00.000Z')
  })
  it('refuses bad input', () => {
    expect(cleanAppointment({ ...base, date: '2026-02-30' }, TZ)).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanAppointment({ ...base, time: '25:00' }, TZ)).toEqual({ ok: false, error: 'bad_time' })
    expect(cleanAppointment({ ...base, minutes: 800 }, TZ)).toEqual({ ok: false, error: 'bad_length' })
    expect(cleanAppointment({ ...base, kind: 'party' }, TZ)).toEqual({ ok: false, error: 'bad_kind' })
    expect(cleanAppointment({ ...base, title: 'x'.repeat(121) }, TZ)).toEqual({ ok: false, error: 'title_too_long' })
  })
})

describe('calendarRange / stepDate', () => {
  it('week starts on Sunday', () => expect(calendarRange('week', '2026-12-23')).toEqual({ from: '2026-12-20', to: '2026-12-26' }))
  it('month covers whole weeks', () => expect(calendarRange('month', '2026-12-19')).toEqual({ from: '2026-11-29', to: '2027-01-02' }))
  it('day is the day', () => expect(calendarRange('day', '2026-12-19')).toEqual({ from: '2026-12-19', to: '2026-12-19' }))
  it('steps', () => {
    expect(stepDate('week', '2026-12-19', 1)).toBe('2026-12-26')
    expect(stepDate('month', '2026-12-19', 1)).toBe('2027-01-01')
    expect(stepDate('day', '2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('shopClock', () => {
  it('reads an instant on the shop clock', () => {
    expect(shopClock('2026-12-21T19:30:00.000Z', TZ)).toEqual({ date: '2026-12-21', minutes: 870, time: '14:30' })
    expect(shopClock('2026-12-22T03:30:00.000Z', TZ).date).toBe('2026-12-21')
  })
})

describe('who', () => {
  const me = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  const other = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
  it('a person without manage only sees their own', () => {
    expect(calendarWho('all', { userId: me, canManage: false })).toBe(me)
    expect(calendarWho(other, { userId: me, canManage: false })).toBe(me)
  })
  it('a manager sees everyone or one person', () => {
    expect(calendarWho('all', { userId: me, canManage: true })).toBe('all')
    expect(calendarWho(other, { userId: me, canManage: true })).toBe(other)
    expect(calendarWho(null, { userId: me, canManage: true })).toBe(me)
  })
  it('acting and booking', () => {
    expect(mayActOnAppointment({ assignedTo: other, userId: me, canManage: false })).toBe(false)
    expect(mayActOnAppointment({ assignedTo: me, userId: me, canManage: false })).toBe(true)
    expect(mayBookFor({ to: other, userId: me, canManage: false })).toBe(false)
    expect(mayBookFor({ to: other, userId: me, canManage: true })).toBe(true)
  })
})

describe('gridSpan', () => {
  it('places 9:00-10:00 in an 8-20 grid', () => {
    const s = gridSpan(9 * 60, 10 * 60)
    expect(s.top).toBeCloseTo(1 / 12)
    expect(s.height).toBeCloseTo(1 / 12)
  })
  it('pins what falls outside the grid', () => {
    expect(gridSpan(6 * 60, 7 * 60).top).toBe(0)
    expect(gridSpan(21 * 60, 22 * 60).top + gridSpan(21 * 60, 22 * 60).height).toBeCloseTo(1)
  })
})

describe('reminderWords', () => {
  it('words the time on the store clock in both languages', () => {
    const w = reminderWords('2026-12-21T19:30:00.000Z', TZ)
    expect(w.en).toEqual({ appointment_date: 'Monday, December 21', appointment_time: '2:30 PM' })
    expect(w.es.appointment_date).toBe('lunes, 21 de diciembre')
  })
})
