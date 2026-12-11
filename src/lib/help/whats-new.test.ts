import { describe, expect, it } from 'vitest'
import { WHATS_NEW, hasUnseenWhatsNew, latestWhatsNewId, unseenWhatsNewIds } from './whats-new'

describe("What's new", () => {
  it('every entry has a unique id, a date, and both languages', () => {
    const ids = new Set<string>()
    for (const e of WHATS_NEW) {
      expect(ids.has(e.id)).toBe(false)
      ids.add(e.id)
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(e.id.startsWith(e.date)).toBe(true)
      for (const l of [e.en, e.es]) {
        expect(l.title.trim()).not.toBe('')
        expect(l.body.trim()).not.toBe('')
      }
    }
  })

  it('is newest first', () => {
    const dates = WHATS_NEW.map((e) => e.date)
    expect([...dates].sort().reverse()).toEqual(dates)
  })

  it('knows what a person has not seen', () => {
    expect(hasUnseenWhatsNew(null)).toBe(true)
    expect(hasUnseenWhatsNew(latestWhatsNewId())).toBe(false)
    expect(unseenWhatsNewIds(null).size).toBe(WHATS_NEW.length)
    expect(unseenWhatsNewIds(WHATS_NEW[1].id)).toEqual(new Set([WHATS_NEW[0].id]))
    expect(unseenWhatsNewIds(latestWhatsNewId()).size).toBe(0)
  })
})
