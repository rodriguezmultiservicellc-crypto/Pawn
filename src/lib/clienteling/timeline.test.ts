import { describe, expect, it } from 'vitest'
import {
  TIMELINE_PAGE,
  eventKey,
  mergeTimeline,
  partLimit,
  shownElsewhere,
  tsSortKey,
  type TimelineCursor,
  type TimelineEvent,
  type TimelinePart,
} from './timeline'

function ev(source: TimelineEvent['source'], id: string, what: string, at: string): TimelineEvent {
  return { key: eventKey(source, id, what), at, source, what, ref: null, href: null, amount: null, text: null, by: null, detail: {} }
}
const part = (source: TimelineEvent['source'], events: TimelineEvent[]): TimelinePart => ({ source, ok: true, events })

describe('tsSortKey', () => {
  it('puts every way the database writes a moment on one sortable form', () => {
    expect(tsSortKey('2026-12-14T15:04:05+00:00')).toBe('2026-12-14T15:04:05.000000')
    expect(tsSortKey('2026-12-14T15:04:05.12+00:00')).toBe('2026-12-14T15:04:05.120000')
    expect(tsSortKey('2026-12-14T15:04:05.123456+00:00')).toBe('2026-12-14T15:04:05.123456')
    expect(tsSortKey('2026-12-14T10:04:05.123456-05:00')).toBe('2026-12-14T15:04:05.123456')
    expect(tsSortKey('2026-12-14T15:04:05.123456Z')).toBe('2026-12-14T15:04:05.123456')
  })
  it('gives nothing for what is not a moment', () => {
    expect(tsSortKey('soon')).toBe('')
  })
})

describe('mergeTimeline', () => {
  it('orders events of every source, newest first', () => {
    const r = mergeTimeline(
      [
        part('sale', [ev('sale', 'a', 'completed', '2026-12-10T12:00:00+00:00')]),
        part('touch', [ev('touch', 'b', 'call', '2026-12-12T09:00:00+00:00')]),
        part('note', [ev('note', 'c', 'added', '2026-12-11T09:00:00.5+00:00')]),
      ],
      null,
    )
    expect(r.events.map((e) => e.key)).toEqual(['touch:b:call', 'note:c:added', 'sale:a:completed'])
    expect(r.next).toBeNull()
    expect(r.failed).toEqual([])
  })

  it('cuts the page and says where the next one starts', () => {
    const many = Array.from({ length: 5 }, (_, i) => ev('sale', `s${i}`, 'completed', `2026-12-0${i + 1}T12:00:00+00:00`))
    const r = mergeTimeline([part('sale', many)], null, 2)
    expect(r.events.map((e) => e.key)).toEqual(['sale:s4:completed', 'sale:s3:completed'])
    expect(r.next).toEqual({ at: '2026-12-04T12:00:00.000000Z', seen: ['sale:s3:completed'] })
  })

  it('the next page leaves out what was shown and keeps the rest of the same moment', () => {
    const same = '2026-12-05T12:00:00+00:00'
    const all = [
      ev('sale', 'a', 'completed', same),
      ev('sale', 'b', 'completed', same),
      ev('sale', 'c', 'completed', same),
      ev('loan', 'd', 'issued', '2026-12-01T12:00:00+00:00'),
    ]
    const first = mergeTimeline([part('sale', all.slice(0, 3)), part('loan', [all[3]])], null, 2)
    expect(first.events.map((e) => e.key)).toEqual(['sale:c:completed', 'sale:b:completed'])
    expect(first.next).toEqual({ at: '2026-12-05T12:00:00.000000Z', seen: ['sale:c:completed', 'sale:b:completed'] })
    // The sources answer again, everything at or before the cursor.
    const second = mergeTimeline([part('sale', all.slice(0, 3)), part('loan', [all[3]])], first.next, 2)
    expect(second.events.map((e) => e.key)).toEqual(['sale:a:completed', 'loan:d:issued'])
    expect(second.next).toBeNull()
  })

  it('carries what was shown when a whole page sits inside one moment', () => {
    const same = '2026-12-05T12:00:00+00:00'
    const five = ['a', 'b', 'c', 'd', 'e'].map((id) => ev('sale', id, 'completed', same))
    const p1 = mergeTimeline([part('sale', five)], null, 2)
    const p2 = mergeTimeline([part('sale', five)], p1.next, 2)
    expect(p2.events.map((e) => e.key)).toEqual(['sale:c:completed', 'sale:b:completed'])
    expect(p2.next?.seen).toEqual(['sale:e:completed', 'sale:d:completed', 'sale:c:completed', 'sale:b:completed'])
    const p3 = mergeTimeline([part('sale', five)], p2.next, 2)
    expect(p3.events.map((e) => e.key)).toEqual(['sale:a:completed'])
    expect(p3.next).toBeNull()
  })

  it('never shows something newer than the cursor', () => {
    const r = mergeTimeline(
      [part('sale', [ev('sale', 'new', 'completed', '2026-12-09T12:00:00+00:00'), ev('sale', 'old', 'completed', '2026-12-01T12:00:00+00:00')])],
      { at: '2026-12-05T12:00:00.000000Z', seen: [] },
    )
    expect(r.events.map((e) => e.key)).toEqual(['sale:old:completed'])
  })

  it('orders by the microsecond, and across time zones', () => {
    const r = mergeTimeline(
      [
        part('sale', [ev('sale', 'a', 'completed', '2026-12-05T12:00:00.000001+00:00')]),
        part('loan', [ev('loan', 'b', 'issued', '2026-12-05T12:00:00.000002+00:00')]),
        part('note', [ev('note', 'c', 'added', '2026-12-05T08:00:00-05:00')]),
      ],
      null,
    )
    expect(r.events.map((e) => e.key)).toEqual(['note:c:added', 'loan:b:issued', 'sale:a:completed'])
  })

  it('reports a source that failed and still shows the others', () => {
    const r = mergeTimeline([{ source: 'sale', ok: false }, { source: 'sale', ok: false }, part('note', [ev('note', 'c', 'added', '2026-12-05T08:00:00+00:00')])], null)
    expect(r.failed).toEqual(['sale'])
    expect(r.events).toHaveLength(1)
  })

  it('drops an event with no real moment', () => {
    expect(mergeTimeline([part('note', [ev('note', 'c', 'added', 'never')])], null).events).toEqual([])
  })
})

describe('partLimit', () => {
  it('asks each source for one more than a page, plus what the cursor already showed', () => {
    expect(partLimit(null)).toBe(TIMELINE_PAGE + 1)
    expect(partLimit({ at: '2026-12-05T12:00:00.000000Z', seen: ['a', 'b'] })).toBe(TIMELINE_PAGE + 3)
  })
})

describe('shownElsewhere (a Sales CRM message its touch already shows)', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString()
  const hidden = (e: TimelineEvent) => e.key.startsWith('message:t')

  it('drops them at once from an answer that is everything the source has', () => {
    const rows = [ev('message', 't1', 'sent', at(3)), ev('message', 'auto', 'sent', at(2)), ev('message', 'orphan', 'sent', at(1))]
    const r = shownElsewhere(rows, hidden, true)
    expect(r.events.map((e) => e.key)).toEqual(['message:auto:sent', 'message:orphan:sent'])
    expect(r.dropAfterMerge).toEqual([])
  })

  it('keeps them through the merge when the answer was cut at the limit, and names them to drop from the page', () => {
    const rows = [ev('message', 't1', 'sent', at(3)), ev('message', 'auto', 'sent', at(2))]
    const r = shownElsewhere(rows, hidden, false)
    expect(r.events.map((e) => e.key)).toEqual(['message:t1:sent', 'message:auto:sent'])
    expect(r.dropAfterMerge).toEqual(['message:t1:sent'])
  })

  // A customer with 80 Sales CRM messages (each shown by its touch), 3 messages
  // with NO touch scattered among them, and 100 sales older than all of it.
  // Paging to the end must show every touch, every orphan and every sale once,
  // and never one of the 80.
  const touched = Array.from({ length: 80 }, (_, i) => ev('message', `t${i}`, 'sent', at(1000 + i * 2)))
  const touches = Array.from({ length: 80 }, (_, i) => ev('touch', `t${i}`, 'text', at(1001 + i * 2)))
  const orphans = [5, 41, 77].map((i) => ev('message', `orphan${i}`, 'sent', at(1000 + i * 2)))
  const sales = Array.from({ length: 100 }, (_, i) => ev('sale', `s${i}`, 'completed', at(i)))
  /** What a source's query answers: its newest rows at or before the cursor, cut at the limit. */
  const query = (all: TimelineEvent[], cursor: TimelineCursor | null) => {
    const L = partLimit(cursor)
    const rows = all
      .filter((e) => cursor === null || tsSortKey(e.at) <= tsSortKey(cursor.at))
      .sort((a, b) => (tsSortKey(a.at) < tsSortKey(b.at) ? 1 : tsSortKey(a.at) > tsSortKey(b.at) ? -1 : a.key < b.key ? 1 : -1))
      .slice(0, L)
    return { rows, complete: rows.length < L }
  }
  const pageAll = (mode: 'rule' | 'drop_before_merge', touchesRead = true) => {
    const shown: string[] = []
    let cursor: TimelineCursor | null = null
    for (let guard = 0; guard < 50; guard++) {
      const m = query([...touched, ...orphans], cursor)
      const split = shownElsewhere(m.rows, hidden, mode === 'rule' ? m.complete : true)
      const touchPart: TimelinePart = touchesRead ? part('touch', query(touches, cursor).rows) : { source: 'touch', ok: false }
      const merged = mergeTimeline([part('message', split.events), touchPart, part('sale', query(sales, cursor).rows)], cursor)
      const drop = new Set(split.dropAfterMerge)
      shown.push(...merged.events.filter((e) => !drop.has(e.key)).map((e) => e.key))
      cursor = merged.next
      if (cursor === null) break
    }
    return shown
  }

  it('paging to the end shows every line once and never a message its touch shows', () => {
    const shown = pageAll('rule')
    const want = [...touches, ...orphans, ...sales].map((e) => e.key)
    expect(new Set(shown).size).toBe(shown.length)
    expect([...shown].sort()).toEqual([...want].sort())
  })

  // Nothing guarantees that the touches fill the page where the dropped rows
  // were: here the touches could not be read at all. Dropped from a cut answer
  // BEFORE the merge, the page is filled with sales older than every message
  // and the cursor moves past the two older messages that have no touch.
  it('the rule shows every message with no touch even when the touches could not be read', () => {
    const shown = pageAll('rule', false)
    expect(orphans.map((o) => o.key).filter((k) => !shown.includes(k))).toEqual([])
    expect(shown.filter((k) => k.startsWith('message:t'))).toEqual([])
    expect(new Set(shown).size).toBe(shown.length)
  })
  it('dropping them from a cut answer before the merge would lose messages — why the rule exists', () => {
    const shown = pageAll('drop_before_merge', false)
    expect(orphans.map((o) => o.key).filter((k) => !shown.includes(k))).toEqual(['message:orphan5:sent', 'message:orphan41:sent'])
  })
})
