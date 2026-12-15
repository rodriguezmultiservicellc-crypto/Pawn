import { describe, expect, it } from 'vitest'
import {
  addDays,
  cleanFollowup,
  followupRefusal,
  isUnassigned,
  isYmd,
  mayActOnFollowup,
  mayAssignFollowupTo,
  myDayBuckets,
  snoozeDate,
  teamSummary,
  telHref,
} from './followups'

describe('dates', () => {
  it('isYmd takes real calendar days only', () => {
    expect(isYmd('2026-12-14')).toBe(true)
    expect(isYmd('2028-02-29')).toBe(true)
    expect(isYmd('2026-02-29')).toBe(false)
    expect(isYmd('2026-13-01')).toBe(false)
    expect(isYmd('12/14/2026')).toBe(false)
    expect(isYmd('')).toBe(false)
  })

  it('addDays crosses months and years', () => {
    expect(addDays('2026-12-14', 1)).toBe('2026-12-15')
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('cleanFollowup', () => {
  const base = { action: 'call', title: ' Call about the chain ', note: '', due_on: '2026-12-18', due_time: '' }

  it('trims and keeps what was typed', () => {
    expect(cleanFollowup(base)).toEqual({
      ok: true,
      value: { action: 'call', title: 'Call about the chain', note: null, due_on: '2026-12-18', due_time: null },
    })
    expect(cleanFollowup({ ...base, note: ' she likes rope ', due_time: '14:30' })).toEqual({
      ok: true,
      value: { action: 'call', title: 'Call about the chain', note: 'she likes rope', due_on: '2026-12-18', due_time: '14:30' },
    })
  })

  it('an appointment needs a time', () => {
    expect(cleanFollowup({ ...base, action: 'appointment' })).toEqual({ ok: false, error: 'time_required' })
    expect(cleanFollowup({ ...base, action: 'appointment', due_time: '09:00' }).ok).toBe(true)
  })

  it('refuses junk', () => {
    expect(cleanFollowup({ ...base, action: 'fax' })).toEqual({ ok: false, error: 'bad_action' })
    expect(cleanFollowup({ ...base, title: '   ' })).toEqual({ ok: false, error: 'title_required' })
    expect(cleanFollowup({ ...base, title: 'x'.repeat(121) })).toEqual({ ok: false, error: 'title_too_long' })
    expect(cleanFollowup({ ...base, note: 'x'.repeat(1001) })).toEqual({ ok: false, error: 'note_too_long' })
    expect(cleanFollowup({ ...base, due_on: '2026-02-30' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanFollowup({ ...base, due_on: '1999-12-31' })).toEqual({ ok: false, error: 'bad_date' })
    expect(cleanFollowup({ ...base, due_time: '25:00' })).toEqual({ ok: false, error: 'bad_time' })
    expect(cleanFollowup({ ...base, due_time: '9am' })).toEqual({ ok: false, error: 'bad_time' })
  })
})

describe('snoozeDate', () => {
  it('counts from the shop\'s today', () => {
    expect(snoozeDate('2026-12-14', 'tomorrow')).toBe('2026-12-15')
    expect(snoozeDate('2026-12-14', 'three_days')).toBe('2026-12-17')
    expect(snoozeDate('2026-12-14', 'next_week')).toBe('2026-12-21')
  })

  it('takes a picked date only when it is after today', () => {
    expect(snoozeDate('2026-12-14', '2026-12-20')).toBe('2026-12-20')
    expect(snoozeDate('2026-12-14', '2026-12-14')).toBeNull()
    expect(snoozeDate('2026-12-14', '2026-12-01')).toBeNull()
    expect(snoozeDate('2026-12-14', 'someday')).toBeNull()
  })
})

describe('who may act', () => {
  const staff = new Set(['me', 'ana'])

  it('isUnassigned: nobody, or a person who is no longer on the staff list', () => {
    expect(isUnassigned(null, staff)).toBe(true)
    expect(isUnassigned('gone', staff)).toBe(true)
    expect(isUnassigned('ana', staff)).toBe(false)
  })

  it('mayActOnFollowup', () => {
    expect(mayActOnFollowup({ assignedTo: 'me', userId: 'me', canManage: false, activeStaff: staff })).toBe(true)
    expect(mayActOnFollowup({ assignedTo: null, userId: 'me', canManage: false, activeStaff: staff })).toBe(true)
    expect(mayActOnFollowup({ assignedTo: 'gone', userId: 'me', canManage: false, activeStaff: staff })).toBe(true)
    expect(mayActOnFollowup({ assignedTo: 'ana', userId: 'me', canManage: false, activeStaff: staff })).toBe(false)
    expect(mayActOnFollowup({ assignedTo: 'ana', userId: 'me', canManage: true, activeStaff: staff })).toBe(true)
  })

  it('mayAssignFollowupTo: me, nobody, the customer\'s salesperson; anyone for a manager', () => {
    const a = { userId: 'me', customerSalesperson: 'ana', canManage: false }
    expect(mayAssignFollowupTo({ ...a, to: 'me' })).toBe(true)
    expect(mayAssignFollowupTo({ ...a, to: null })).toBe(true)
    expect(mayAssignFollowupTo({ ...a, to: 'ana' })).toBe(true)
    expect(mayAssignFollowupTo({ ...a, to: 'luis' })).toBe(false)
    expect(mayAssignFollowupTo({ ...a, to: 'luis', canManage: true })).toBe(true)
  })
})

describe('followupRefusal: what the server answers before it writes', () => {
  const staff = new Set(['me', 'ana'])
  const mine = { status: 'open', assignedTo: 'me', expectedAssignedTo: 'me', userId: 'me', canManage: false, activeStaff: staff }

  it('lets the person act on what their page showed', () => {
    expect(followupRefusal(mine)).toBeNull()
    expect(followupRefusal({ ...mine, assignedTo: null, expectedAssignedTo: null })).toBeNull()
    expect(followupRefusal({ ...mine, assignedTo: 'gone', expectedAssignedTo: 'gone' })).toBeNull()
    expect(followupRefusal({ ...mine, assignedTo: 'ana', expectedAssignedTo: 'ana', canManage: true })).toBeNull()
  })

  it('a finished follow-up is closed, whoever asks', () => {
    expect(followupRefusal({ ...mine, status: 'done' })).toBe('closed')
    expect(followupRefusal({ ...mine, status: 'dismissed', assignedTo: 'ana', canManage: true })).toBe('closed')
  })

  it('changed hands since the page loaded: taken, before the permission is looked at', () => {
    // The page showed nobody; Ana took it since.
    expect(followupRefusal({ ...mine, assignedTo: 'ana', expectedAssignedTo: null })).toBe('taken')
    // The page showed it as mine; it was given to nobody since (I could still act on it: refused anyway).
    expect(followupRefusal({ ...mine, assignedTo: null, expectedAssignedTo: 'me' })).toBe('taken')
    // A manager's stale page is refused too.
    expect(followupRefusal({ ...mine, assignedTo: 'ana', expectedAssignedTo: 'me', canManage: true })).toBe('taken')
  })

  it('someone else\'s, as the page showed: not allowed', () => {
    expect(followupRefusal({ ...mine, assignedTo: 'ana', expectedAssignedTo: 'ana' })).toBe('not_allowed')
  })
})

describe('telHref', () => {
  it('keeps the digits, and a leading +', () => {
    expect(telHref('(813) 555-1212')).toBe('tel:8135551212')
    expect(telHref('+1 813.555.1212')).toBe('tel:+18135551212')
    expect(telHref('  +52 55 1234 5678 ')).toBe('tel:+525512345678')
    expect(telHref('813+555')).toBe('tel:813555')
  })

  it('drops an extension: everything from the first letter on', () => {
    expect(telHref('813-555-1212 x12')).toBe('tel:8135551212')
    expect(telHref('813-555-1212 ext. 4')).toBe('tel:8135551212')
    expect(telHref('+1 813 555 1212 Ext 99')).toBe('tel:+18135551212')
    expect(telHref('8135551212 (casa)')).toBe('tel:8135551212')
  })

  it('null when no digits are left', () => {
    expect(telHref('')).toBeNull()
    expect(telHref('   ')).toBeNull()
    expect(telHref('+')).toBeNull()
    expect(telHref('call 813-555-1212')).toBeNull()
    expect(telHref('ext 12')).toBeNull()
  })
})

describe('myDayBuckets', () => {
  const f = (id: string, due_on: string, assigned_to: string | null, due_time: string | null = null) => ({ id, due_on, due_time, assigned_to })
  const rows = [
    f('late', '2026-12-10', 'me'),
    f('today-untimed', '2026-12-14', 'me'),
    f('today-10', '2026-12-14', 'me', '10:00:00'),
    f('today-9', '2026-12-14', 'me', '09:00:00'),
    f('soon', '2026-12-18', 'me'),
    f('edge', '2026-12-21', 'me'),
    f('far', '2026-12-22', 'me'),
    f('nobody', '2026-12-12', null),
    f('gone', '2026-12-30', 'gone'),
    f('anas', '2026-12-14', 'ana'),
  ]
  const b = myDayBuckets(rows, { userId: 'me', today: '2026-12-14', activeStaff: new Set(['me', 'ana']) })
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id)

  it('mine by day; appointments first, by time', () => {
    expect(ids(b.overdue)).toEqual(['late'])
    expect(ids(b.today)).toEqual(['today-9', 'today-10', 'today-untimed'])
    expect(ids(b.comingUp)).toEqual(['soon', 'edge'])
  })

  it('unassigned: nobody\'s and a departed person\'s, whatever the date', () => {
    expect(ids(b.unassigned)).toEqual(['nobody', 'gone'])
  })

  it('someone else\'s and the far future are in no bucket', () => {
    const all = [...b.overdue, ...b.today, ...b.comingUp, ...b.unassigned].map((x) => x.id)
    expect(all).not.toContain('anas')
    expect(all).not.toContain('far')
  })
})

describe('teamSummary', () => {
  const s = teamSummary({
    staff: [{ id: 'ana', name: 'Ana' }, { id: 'me', name: 'Me' }],
    customerCounts: new Map([['ana', 40], ['gone', 12]]),
    followups: [
      { assigned_to: 'ana', due_on: '2026-12-10' },
      { assigned_to: 'ana', due_on: '2026-12-20' },
      { assigned_to: 'gone', due_on: '2026-12-01' },
      { assigned_to: null, due_on: '2026-12-14' },
    ],
    today: '2026-12-14',
  })

  it('a line per person on the staff list', () => {
    expect(s.lines).toEqual([
      { id: 'ana', name: 'Ana', customers: 40, open: 2, overdue: 1 },
      { id: 'me', name: 'Me', customers: 0, open: 0, overdue: 0 },
    ])
  })

  it('people who left still hold customers and follow-ups', () => {
    expect(s.left).toEqual([{ id: 'gone', customers: 12, open: 1 }])
  })

  it('unassigned counts nobody\'s and the departed\'s', () => {
    expect(s.unassigned).toBe(2)
  })
})
