/**
 * Sales CRM: a customer's timeline (CLAUDE.md rule 68). Pure — the browser
 * may import it.
 *
 * Nothing is copied into a timeline table. Each source table is asked for
 * its newest rows at or before a cursor (src/lib/clienteling/
 * timeline-server.ts); `mergeTimeline` orders what came back and cuts the
 * page. Each query asks for `partLimit(cursor)` rows — one more than a page,
 * plus the rows the cursor already showed at its own moment — so the newest
 * page of the whole is always inside what the queries returned.
 */

export const TIMELINE_SOURCES = [
  'sale',
  'return',
  'layaway',
  'repair',
  'quote',
  'loan',
  'appraisal',
  'message',
  'touch',
  'followup',
  'opportunity',
  'wishlist',
  'assignment',
  'note',
] as const
export type TimelineSource = (typeof TIMELINE_SOURCES)[number]

export const TIMELINE_PAGE = 30

/**
 * The browser event the Sales CRM's forms fire on `window` after they saved
 * something the timeline shows (a call, a message, a follow-up finished):
 * the timeline card starts over from its first page.
 */
export const TIMELINE_CHANGED = 'clienteling:changed'

export type TimelineEvent = {
  /** `${source}:${record id}:${what}` — unique, and the tie-break of the order. */
  key: string
  /** The moment, as the database wrote it. */
  at: string
  source: TimelineSource
  /** What happened, as a code: the screen's words are t.clienteling.timeline.events[`${source}_${what}`]. */
  what: string
  /** The record's printed number (sale #, ticket #), when it has one. */
  ref: string | null
  /** The record's page, when it has one. */
  href: string | null
  amount: number | null
  /** Words a person wrote: a note, what happened, a message. */
  text: string | null
  /** The user id of who did it; the server turns it into a name. */
  by: string | null
  /** Small facts the screen words itself — codes, never sentences. */
  detail: Record<string, string | null>
}

/** Where the next page starts: a moment, and what was already shown AT that moment. */
export type TimelineCursor = { at: string; seen: string[] }

export type TimelinePart = { source: TimelineSource; ok: true; events: TimelineEvent[] } | { source: TimelineSource; ok: false }

export function eventKey(source: TimelineSource, id: string, what: string): string {
  return `${source}:${id}:${what}`
}

/**
 * A moment as one sortable text, UTC, to the microsecond:
 * 'YYYY-MM-DDTHH:MM:SS.ffffff'. The database writes '…05+00:00',
 * '…05.12+00:00' or '…05.123456+00:00' for the same column, which do not
 * sort as text. '' when it is not a moment.
 */
export function tsSortKey(iso: string): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const fraction = /\.(\d+)/.exec(iso)?.[1] ?? ''
  return new Date(ms).toISOString().slice(0, 23) + fraction.padEnd(6, '0').slice(3, 6)
}

/** How many rows each query asks for. */
export function partLimit(cursor: TimelineCursor | null): number {
  return TIMELINE_PAGE + 1 + (cursor?.seen.length ?? 0)
}

/**
 * One page, newest first. `next` is null when nothing older is left.
 * `failed` names the sources that could not be read: the screen says so —
 * a gap is never silent (rule 53).
 */
export function mergeTimeline(
  parts: ReadonlyArray<TimelinePart>,
  cursor: TimelineCursor | null,
  limit: number = TIMELINE_PAGE,
): { events: TimelineEvent[]; next: TimelineCursor | null; failed: TimelineSource[] } {
  const seen = new Set(cursor?.seen ?? [])
  const cursorKey = cursor ? tsSortKey(cursor.at) : null
  const failed: TimelineSource[] = []
  const found = new Map<string, { e: TimelineEvent; k: string }>()
  for (const p of parts) {
    if (!p.ok) {
      if (!failed.includes(p.source)) failed.push(p.source)
      continue
    }
    for (const e of p.events) {
      const k = tsSortKey(e.at)
      if (k === '' || seen.has(e.key)) continue
      if (cursorKey !== null && k > cursorKey) continue
      found.set(e.key, { e, k })
    }
  }
  const sorted = [...found.values()].sort((a, b) =>
    a.k !== b.k ? (a.k < b.k ? 1 : -1) : a.e.key < b.e.key ? 1 : a.e.key > b.e.key ? -1 : 0,
  )
  const page = sorted.slice(0, limit)
  if (sorted.length <= limit || page.length === 0) return { events: page.map((x) => x.e), next: null, failed }
  const lastKey = page[page.length - 1].k
  const carried = cursorKey === lastKey ? [...seen] : []
  return {
    events: page.map((x) => x.e),
    next: { at: `${lastKey}Z`, seen: [...carried, ...page.filter((x) => x.k === lastKey).map((x) => x.e.key)] },
    failed,
  }
}

/**
 * Rows of one source that ANOTHER source already shows (a Sales CRM message
 * its touch shows): never on the page twice — and never dropped in a way
 * that makes the cursor skip older rows.
 *
 * `complete`: the query answered with FEWER rows than it was asked for, so
 * this is everything the source has at or before the cursor — those rows are
 * dropped here, exactly. Otherwise the answer was cut at the limit: dropping
 * rows now would hand `mergeTimeline` fewer than the rows it counts on, the
 * page would be filled from other sources past this one's oldest row, and
 * what lies between would never be shown. So they STAY in the merge (they
 * hold their place and move the cursor like any row) and the caller drops
 * the keys in `dropAfterMerge` from the page AFTER it. Such a page can show
 * fewer lines than a full one; the next page still reaches every row.
 */
export function shownElsewhere(
  events: ReadonlyArray<TimelineEvent>,
  isShownElsewhere: (e: TimelineEvent) => boolean,
  complete: boolean,
): { events: TimelineEvent[]; dropAfterMerge: string[] } {
  if (complete) return { events: events.filter((e) => !isShownElsewhere(e)), dropAfterMerge: [] }
  return { events: [...events], dropAfterMerge: events.filter(isShownElsewhere).map((e) => e.key) }
}
