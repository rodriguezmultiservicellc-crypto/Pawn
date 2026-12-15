import { describe, expect, it } from 'vitest'
import { TIMELINE_PAGE, eventKey, mergeTimeline, partLimit, tsSortKey, type TimelineEvent, type TimelinePart } from './timeline'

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
