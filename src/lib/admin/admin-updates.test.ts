import { describe, expect, it } from 'vitest'
import { ADMIN_UPDATES } from './admin-updates'
import { WHATS_NEW } from '@/lib/help/whats-new'

describe('ADMIN_UPDATES', () => {
  it('every entry has a unique id, a date, and both languages', () => {
    const ids = new Set<string>()
    for (const e of ADMIN_UPDATES) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(e.id.startsWith(e.date)).toBe(true)
      expect(ids.has(e.id)).toBe(false)
      ids.add(e.id)
      for (const l of [e.en, e.es]) {
        expect(l.title.trim().length).toBeGreaterThan(3)
        expect(l.body.trim().length).toBeGreaterThan(20)
      }
      if (e.href) expect(e.href.startsWith('/admin')).toBe(true)
    }
  })
  it('is newest first', () => {
    const dates = ADMIN_UPDATES.map((e) => e.date)
    expect([...dates].sort().reverse()).toEqual(dates)
  })
  it('a change is in ONE list: nothing here is also in the stores’ What’s new', () => {
    const store = new Set(WHATS_NEW.map((e) => e.id))
    expect(ADMIN_UPDATES.filter((e) => store.has(e.id))).toEqual([])
  })
})
