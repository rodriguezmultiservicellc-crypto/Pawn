import { describe, expect, it } from 'vitest'
import { cleanPushed, pushSortDay, storeWhatsNew, type PushedUpdate } from './store-updates'
import { hasUnseenWhatsNew, unseenWhatsNewIds, type WhatsNewEntry } from './whats-new'
import type { AdminUpdate } from '@/lib/admin/admin-updates'

const words = { title: 'Title here', body: 'Body text that is long enough.' }
const code: WhatsNewEntry[] = [
  { id: '2026-12-19-b', date: '2026-12-19', en: words, es: words },
  { id: '2026-12-10-a', date: '2026-12-10', en: words, es: words },
]
const admin: AdminUpdate[] = [
  { id: '2026-12-17-x', date: '2026-12-17', en: words, es: words },
  { id: '2026-12-17-y', date: '2026-12-17', en: words, es: words },
]
const push = (id: string, day: string, sort: string, at = `${day}T15:00:00Z`): PushedUpdate => ({ id, at, day, sort })

describe('cleanPushed', () => {
  it('keeps well-formed rows, one per id', () => {
    const a = push('2026-12-17-x', '2026-12-17', '2026-12-19')
    expect(cleanPushed({ pushed: [a, a, { id: 1 }, null, { ...a, id: 'z', day: 'soon' }] })).toEqual([a])
    expect(cleanPushed(null)).toEqual([])
    expect(cleanPushed({ pushed: 'no' })).toEqual([])
  })
})

describe('pushSortDay', () => {
  it('lands on top: the later of today and the newest entry on the list', () => {
    expect(pushSortDay('2026-12-17', code)).toBe('2026-12-19')
    expect(pushSortDay('2026-12-25', code)).toBe('2026-12-25')
    expect(pushSortDay('2026-12-17', [])).toBe('2026-12-17')
  })
})

describe('storeWhatsNew', () => {
  it('nothing pushed = the code list', () => {
    expect(storeWhatsNew([], admin, code)).toEqual(code)
  })
  it('a pushed update goes on top, shown with the day it was pushed', () => {
    const list = storeWhatsNew([push('2026-12-17-x', '2026-12-17', '2026-12-19')], admin, code)
    expect(list.map((e) => e.id)).toEqual(['2026-12-17-x', '2026-12-19-b', '2026-12-10-a'])
    expect(list[0].date).toBe('2026-12-17')
    expect(list[0].en).toBe(words)
  })
  it('a person who had seen everything sees the pushed one as new, and only it', () => {
    const list = storeWhatsNew([push('2026-12-17-x', '2026-12-17', '2026-12-19')], admin, code)
    expect(unseenWhatsNewIds('2026-12-19-b', list)).toEqual(new Set(['2026-12-17-x']))
    expect(hasUnseenWhatsNew('2026-12-17-x', list)).toBe(false)
  })
  it('two pushes: the later one first; a code entry added later goes above both', () => {
    const pushed = [
      push('2026-12-17-x', '2026-12-17', '2026-12-19', '2026-12-17T15:00:00Z'),
      push('2026-12-17-y', '2026-12-17', '2026-12-19', '2026-12-17T16:00:00Z'),
    ]
    const later: WhatsNewEntry[] = [{ id: '2026-12-22-c', date: '2026-12-22', en: words, es: words }, ...code]
    expect(storeWhatsNew(pushed, admin, later).map((e) => e.id)).toEqual([
      '2026-12-22-c', '2026-12-17-y', '2026-12-17-x', '2026-12-19-b', '2026-12-10-a',
    ])
  })
  it('pulled back: a person whose "seen" was the pushed one sees nothing new', () => {
    expect(unseenWhatsNewIds('2026-12-17-x', code).size).toBe(1) // by its date: only 12-19-b is after it
    expect(unseenWhatsNewIds('2026-12-19-x', code).size).toBe(0)
  })
  it('skips an id that is no longer an admin update', () => {
    expect(storeWhatsNew([push('gone', '2026-12-17', '2026-12-19')], admin, code)).toEqual(code)
  })
})
