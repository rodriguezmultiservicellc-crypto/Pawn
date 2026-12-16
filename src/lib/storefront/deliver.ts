/**
 * How a run of the ping cron goes (patches/0254-0255), with its outside
 * calls passed in so it is tested without a database or a network. The
 * server wiring is deliver-server.ts.
 *
 * - Sites are worked on side by side (`concurrency`), each site's pings one
 *   after the other — a slow site holds one lane, never the others.
 * - A site that answered 2xx to everything it got keeps draining: once no
 *   site is waiting for a lane, its lane claims more of ITS pings
 *   (`claimMore`) until the deadline, an error, or nothing is due. So a bulk
 *   change goes out in minutes, not 5 pings a minute.
 * - A site that did not answer at all (timeout, refused connection, a
 *   private address) is not tried again in this run: its other pings wait
 *   as long as the one that failed (`site_down`: the 24 h clock starts, it
 *   is not a try).
 * - Nothing new is started after `deadlineMs`: what is left is put back for
 *   a minute, never dropped, and not counted as a try.
 * - A site whose webhook is gone (deleted site, address removed): its pings
 *   are given up. A secret that cannot be read: tried again later.
 * - A site suspended for billing (rule 70) is never POSTed to: its pings
 *   wait (not a try) and go out when the suspension is lifted — or are given
 *   up by the database's 7-day limit.
 * - Every claimed ping ends in exactly one `done` call. A `done` that fails
 *   is logged and the lease runs out: the ping is sent again (at least once).
 */

import { eventEnvelope, nextRetrySeconds, type EventRow } from './signing'
import type { PostResult } from './safe-post'

export type { PostResult } from './safe-post'

/** `attempts` = POSTs made before this run's (patches/0255: the claim no longer counts one). */
export type ClaimedEvent = EventRow & { site_id: string; tenant_id: string; attempts: number }
export type Target = { kind: 'ok'; url: string; secret: string } | { kind: 'gone' } | { kind: 'no_secret' } | { kind: 'suspended' }
/** posted = a request went (a try); site_down = not sent, the site failed another ping of this run; no = not sent. */
export type Tried = 'posted' | 'site_down' | 'no'
export type DoneArgs = {
  id: string
  ok: boolean
  status: number | null
  error: string | null
  retrySeconds: number
  giveUp: boolean
  tried: Tried
}

export type DeliverDeps = {
  target: (siteId: string) => Promise<Target>
  post: (url: string, secret: string, body: string) => Promise<PostResult>
  done: (args: DoneArgs) => Promise<void>
  /** More due pings of one site (claimed). */
  claimMore: (siteId: string) => Promise<ClaimedEvent[]>
  nowMs: () => number
}

export type DeliverSummary = {
  claimed: number
  delivered: number
  retrying: number
  dropped: number
  skipped: number
}

/** Put back for this long when the run ran out of time or could not read the site (not the site's fault). */
export const NOT_SENT_RETRY_S = 60
/** A site whose signing secret is missing: looked at again this often. */
export const NO_SECRET_RETRY_S = 900
/** A site suspended for billing: its pings are not sent and are looked at again this often. */
export const SUSPENDED_RETRY_S = 3600

export async function deliverClaimed(
  events: ClaimedEvent[],
  deps: DeliverDeps,
  opts: { concurrency: number; deadlineMs: number },
): Promise<DeliverSummary> {
  const sum: DeliverSummary = { claimed: events.length, delivered: 0, retrying: 0, dropped: 0, skipped: 0 }
  const bySite = new Map<string, ClaimedEvent[]>()
  for (const e of events) bySite.set(e.site_id, [...(bySite.get(e.site_id) ?? []), e])
  const sites = [...bySite.entries()]

  const finish = async (args: DoneArgs) => {
    try {
      await deps.done(args)
    } catch (err) {
      console.error('[storefront.deliver] could not record', args.id, err instanceof Error ? err.message : err)
    }
  }

  /** Sends one site's list; true when every ping was delivered. */
  const sendList = async (target: Target, list: ClaimedEvent[], state: { downRetry: number | null }) => {
    let allOk = true
    for (const e of list) {
      if (target.kind === 'gone') {
        await finish({ id: e.id, ok: false, status: null, error: 'webhook_removed', retrySeconds: 0, giveUp: true, tried: 'no' })
        sum.dropped++
        allOk = false
        continue
      }
      if (target.kind === 'suspended') {
        await finish({ id: e.id, ok: false, status: null, error: 'site_suspended', retrySeconds: SUSPENDED_RETRY_S, giveUp: false, tried: 'no' })
        sum.skipped++
        allOk = false
        continue
      }
      if (target.kind === 'no_secret') {
        await finish({ id: e.id, ok: false, status: null, error: 'no_secret', retrySeconds: NO_SECRET_RETRY_S, giveUp: false, tried: 'no' })
        sum.retrying++
        allOk = false
        continue
      }
      if (state.downRetry !== null) {
        await finish({ id: e.id, ok: false, status: null, error: 'site_down', retrySeconds: state.downRetry, giveUp: false, tried: 'site_down' })
        sum.skipped++
        allOk = false
        continue
      }
      if (deps.nowMs() >= opts.deadlineMs) {
        await finish({ id: e.id, ok: false, status: null, error: 'not_sent', retrySeconds: NOT_SENT_RETRY_S, giveUp: false, tried: 'no' })
        sum.skipped++
        allOk = false
        continue
      }
      const retry = nextRetrySeconds(e.attempts + 1)
      const r = await deps.post(target.url, target.secret, JSON.stringify(eventEnvelope(e)))
      await finish({ id: e.id, ok: r.ok, status: r.status, error: r.error, retrySeconds: retry, giveUp: false, tried: 'posted' })
      if (r.ok) {
        sum.delivered++
      } else {
        sum.retrying++
        allOk = false
        if (r.status === null) state.downRetry = retry
      }
    }
    return allOk
  }

  const runSite = async (siteId: string, list: ClaimedEvent[]) => {
    let target: Target
    try {
      target = await deps.target(siteId)
    } catch (err) {
      console.error('[storefront.deliver] target', siteId, err instanceof Error ? err.message : err)
      for (const e of list) {
        await finish({ id: e.id, ok: false, status: null, error: 'target_read_failed', retrySeconds: NOT_SENT_RETRY_S, giveUp: false, tried: 'no' })
        sum.retrying++
      }
      return
    }
    const state = { downRetry: null as number | null }
    let allOk = await sendList(target, list, state)
    // Drain: only while no other site is waiting for a lane, so no site ever waits behind a busy one.
    while (allOk && sites.length === 0 && deps.nowMs() < opts.deadlineMs) {
      let more: ClaimedEvent[]
      try {
        more = await deps.claimMore(siteId)
      } catch (err) {
        console.error('[storefront.deliver] claim more', siteId, err instanceof Error ? err.message : err)
        return
      }
      if (more.length === 0) return
      sum.claimed += more.length
      allOk = await sendList(target, more, state)
    }
  }

  const lane = async () => {
    for (let next = sites.shift(); next; next = sites.shift()) await runSite(next[0], next[1])
  }
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency) }, lane))
  return sum
}
