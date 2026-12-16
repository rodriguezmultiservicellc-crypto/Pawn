'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { ClockCounterClockwise } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { OUTCOME_CUSTOMER_DELETED } from '@/lib/clienteling/followups'
import { OPP_LOST_CUSTOMER_DELETED } from '@/lib/clienteling/opportunities'
import { TIMELINE_CHANGED, type TimelineCursor, type TimelineSource } from '@/lib/clienteling/timeline'
import type { TimelineRow } from '@/lib/clienteling/timeline-server'
import { loadTimelineAction, removeTouchAction } from '@/app/(staff)/clienteling/contact-actions'
import { ruleVarsOf } from '@/lib/clienteling/auto-followups'
import { useFollowupTitle } from './useFollowupTitle'

const btn = 'rounded-md border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:bg-background disabled:opacity-50'
const pill = 'rounded-full border px-2 py-0.5 text-xs'
type Tone = 'plain' | 'bad' | 'warn'
const TONE: Record<Tone, string> = {
  plain: 'border-border text-text-secondary',
  bad: 'border-danger/30 bg-danger/10 text-danger',
  warn: 'border-warning/40 bg-warning/10 text-foreground',
}

/** A load that failed: why, and the page it asked for (null = the first page), so "Try again" asks for the same one. */
type LoadError = { code: 'off' | 'not_found' | 'failed'; cursor: TimelineCursor | null }

/**
 * Everything that happened with the customer, newest first, 30 at a time
 * (CLAUDE.md rule 68).
 *
 * It sits near the bottom of the customer's Sales CRM page, so it does NOT
 * load on mount: it loads its first page when it is first SEEN (an
 * IntersectionObserver never fires for an element off screen or hidden), once.
 * It starts over when a form on the page says something changed
 * (TIMELINE_CHANGED).
 */
export function CustomerTimelineCard({ customerId }: { customerId: string }) {
  const { t } = useI18n()
  const titleOf = useFollowupTitle()
  const c = t.clienteling
  const tl = c.timeline
  const errors = c.errors as Record<string, string>
  const timeZone = useShopTimeZone()
  const root = useRef<HTMLElement>(null)
  /** The number of the newest load asked for: an answer to an older one is dropped. */
  const latest = useRef(0)
  const [seen, setSeen] = useState(false)
  const [rows, setRows] = useState<TimelineRow[] | null>(null)
  const [next, setNext] = useState<TimelineCursor | null>(null)
  const [failed, setFailed] = useState<TimelineSource[]>([])
  const [loadError, setLoadError] = useState<LoadError | null>(null)
  /** Why a Remove was refused: a key of t.clienteling.errors. */
  const [removeError, setRemoveError] = useState<string | null>(null)
  /** The row whose "Remove it / Keep it" is showing. */
  const [removing, setRemoving] = useState<string | null>(null)
  const [pending, start] = useTransition()

  /** `cursor` null = the first page, which replaces the list; a cursor = the next page, added below it. */
  const load = useCallback(
    (cursor: TimelineCursor | null) =>
      start(async () => {
        const mine = ++latest.current
        let r: Awaited<ReturnType<typeof loadTimelineAction>>
        try {
          r = await loadTimelineAction({ customerId, cursor })
        } catch {
          r = { ok: false, error: 'failed' }
        }
        // A newer load was asked for meanwhile: this answer is old.
        if (mine !== latest.current) return
        if (!r.ok) {
          setLoadError({ code: r.error, cursor })
          return
        }
        const page = r.page
        setLoadError(null)
        setRows((old) => {
          if (cursor === null || old === null) return page.rows
          // A row already on screen is never added a second time.
          const shown = new Set(old.map((x) => x.key))
          return [...old, ...page.rows.filter((x) => !shown.has(x.key))]
        })
        setNext(page.next)
        setFailed((old) => (cursor === null ? page.failed : [...new Set([...old, ...page.failed])]))
      }),
    [customerId],
  )

  // The first page is asked for when the card is first SEEN.
  useEffect(() => {
    const el = root.current
    if (!el || seen) return
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      io.disconnect()
      setSeen(true)
      load(null)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [seen, load])

  // A form on the page saved something the timeline shows: start over. Before
  // the card was ever seen there is nothing to redo — its first sight loads.
  useEffect(() => {
    if (!seen) return
    const again = () => load(null)
    window.addEventListener(TIMELINE_CHANGED, again)
    return () => window.removeEventListener(TIMELINE_CHANGED, again)
  }, [seen, load])

  const remove = (row: TimelineRow) => {
    // An earlier refusal is not about this try.
    setRemoveError(null)
    start(async () => {
      let r: Awaited<ReturnType<typeof removeTouchAction>>
      try {
        r = await removeTouchAction({ touchId: row.detail.touchId ?? '' })
      } catch {
        r = { ok: false, error: 'failed' }
      }
      // 'not_found' = someone else removed it meanwhile: it is gone either way.
      if (!r.ok && r.error !== 'not_found') {
        setRemoveError(r.error)
        return
      }
      setRemoveError(null)
      setRemoving(null)
      // Gone from the screen at once, then the list is read again from the top.
      setRows((old) => (old ? old.filter((x) => x.key !== row.key) : old))
      load(null)
    })
  }

  /** An event this screen has no words for yet is named by where it came from — never by its code. */
  const label = (e: TimelineRow) => (tl.events as Record<string, string>)[`${e.source}_${e.what}`] ?? tl.sources[e.source]
  /** Short facts after the label, each in its own pill. `bad`: it did not reach the customer. `warn`: nobody knows whether it did. */
  const tags = (e: TimelineRow): { text: string; tone: Tone }[] => {
    const out: { text: string; tone: Tone }[] = []
    const add = (text: string | undefined, tone: Tone = 'plain') => {
      if (text) out.push({ text, tone })
    }
    const code = e.detail.status ?? ''
    const status = (tl.messageStatus as Record<string, string>)[code]
    const undelivered = code === 'failed' || code === 'opted_out'
    if (e.source === 'message') {
      add((t.comms.kindLabels as Record<string, string>)[e.detail.kind ?? ''])
      add((tl.channels as Record<string, string>)[e.detail.channel ?? ''])
      add(status, undelivered ? 'bad' : 'plain')
    } else if (e.source === 'touch') {
      // A text / email that was NOT sent says why: the store had that channel
      // not set up (nothing went to any service), else the service refused it.
      if (e.detail.outcome === 'failed') {
        const why = e.detail.notSetUp ? c.contact.blocks[e.what === 'email' ? 'email_not_set_up' : 'text_not_set_up'] : errors.send_failed
        add(c.contact.notSent.replace('{reason}', why), 'bad')
      }
      // The service never confirmed (patches/0246): it may be with the customer —
      // neither "sent" nor "not sent", whatever message_log's own status says.
      else if (e.detail.outcome === 'unknown') add(c.contact.outcomes.unknown, 'warn')
      // A sent text / email says how its delivery stands; a call or visit, how it went.
      else add(status ?? (c.contact.outcomes as Record<string, string>)[e.detail.outcome ?? ''], undelivered ? 'bad' : 'plain')
    } else if (e.source === 'opportunity') {
      const stages = c.opportunities.stages as Record<string, string>
      if (e.what === 'moved') {
        const from = stages[e.detail.from ?? '']
        const to = stages[e.detail.to ?? '']
        // A stage this screen has no word for prints nothing — never its code.
        if (from && to) add(tl.stageMove.replace('{from}', from).replace('{to}', to))
      } else if (e.what === 'lost' && e.detail.reason) {
        const reason = e.detail.reason === OPP_LOST_CUSTOMER_DELETED ? c.opportunities.lostCustomerDeleted : e.detail.reason
        add(c.opportunities.lostBecause.replace('{reason}', reason))
      }
    } else if (e.source === 'wishlist') {
      // The occasion is words a person typed: shown as they are.
      add(e.detail.occasion ?? undefined)
    }
    return out
  }
  const words = (e: TimelineRow): string | null => {
    if (e.source === 'followup') {
      const said = e.text === OUTCOME_CUSTOMER_DELETED ? c.followups.outcomeCustomerDeleted : e.text
      const title = titleOf({ title: e.detail.title ?? '', rule_key: e.detail.ruleKey ?? null, rule_vars: ruleVarsOf(e.detail.ruleVars) })
      return [title, said].filter(Boolean).join(' · ') || null
    }
    if (e.source === 'assignment') {
      const change = tl.assignment.replace('{from}', e.detail.from ?? tl.nobody).replace('{to}', e.detail.to ?? tl.nobody)
      return [change, e.text].filter(Boolean).join(' · ')
    }
    return e.text
  }

  return (
    <section ref={root} className="rounded-xl border border-border bg-card p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
        <ClockCounterClockwise size={16} weight="bold" />
        {tl.title}
      </h3>
      {loadError ? (
        <p role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {loadError.code === 'failed' ? tl.loadFailed : errors[loadError.code]}
          <button type="button" className={btn} disabled={pending} onClick={() => load(loadError.cursor)}>
            {tl.retry}
          </button>
        </p>
      ) : null}
      {removeError ? (
        <p role="alert" className="mb-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {errors[removeError] ?? errors.failed}
        </p>
      ) : null}
      {failed.length > 0 ? (
        <p role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-foreground">
          {tl.sourceFailed.replace('{what}', failed.map((s) => tl.sources[s]).join(', '))}
          <button type="button" className={btn} disabled={pending} onClick={() => load(null)}>
            {tl.retry}
          </button>
        </p>
      ) : null}
      {rows === null ? (
        loadError ? null : <p className="text-sm text-muted">{tl.loading}</p>
      ) : rows.length === 0 ? (
        // "Nothing yet" only when every source answered: a source that failed is named above instead.
        failed.length > 0 ? null : <p className="text-sm text-muted">{tl.empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((e) => {
            const said = words(e)
            return (
              <li key={e.key} className="py-2.5">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
                  <span className="font-mono text-xs text-text-secondary">{shortDateTime(e.at, timeZone)}</span>
                  <span className="font-semibold text-foreground">{label(e)}</span>
                  {e.href ? (
                    <Link href={e.href} className="font-mono text-blue hover:underline">
                      {e.ref ?? tl.open}
                    </Link>
                  ) : e.ref ? (
                    <span className="font-mono text-foreground">{e.ref}</span>
                  ) : null}
                  {e.amount !== null ? <span className="font-mono text-foreground">{formatMoney(e.amount)}</span> : null}
                  {tags(e).map((tag, i) => (
                    <span key={i} className={`${pill} ${TONE[tag.tone]}`}>
                      {tag.text}
                    </span>
                  ))}
                  {e.byName ? <span className="text-xs text-text-secondary">{tl.by.replace('{name}', e.byName)}</span> : null}
                  {e.removable ? (
                    removing === e.key ? (
                      <>
                        <button type="button" className={btn} disabled={pending} onClick={() => remove(e)}>
                          {tl.removeConfirm}
                        </button>
                        <button
                          type="button"
                          className={btn}
                          disabled={pending}
                          onClick={() => {
                            setRemoving(null)
                            setRemoveError(null)
                          }}
                        >
                          {tl.removeCancel}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={btn}
                        disabled={pending}
                        onClick={() => {
                          setRemoving(e.key)
                          setRemoveError(null)
                        }}
                      >
                        {tl.remove}
                      </button>
                    )
                  ) : null}
                </div>
                {said ? <p className="mt-0.5 whitespace-pre-wrap text-xs text-muted">{said}</p> : null}
              </li>
            )
          })}
        </ul>
      )}
      {rows !== null && next ? (
        <button type="button" className={`${btn} mt-3`} disabled={pending} onClick={() => load(next)}>
          {pending ? tl.loading : tl.older}
        </button>
      ) : null}
    </section>
  )
}
