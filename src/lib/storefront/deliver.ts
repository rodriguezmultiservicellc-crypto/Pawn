/**
 * How a run of the ping cron goes (patches/0254), with its outside calls
 * passed in so it is tested without a database or a network. The server
 * wiring is deliver-server.ts.
 *
 * - Sites are worked on side by side (`concurrency`), each site's pings one
 *   after the other — a slow site holds one lane, never the others.
 * - A site that did not answer at all (timeout, refused connection, a
 *   private address) is not tried again in this run: its other pings wait
 *   for their next retry without a request.
 * - Nothing new is started after `deadlineMs`: what is left is put back for
 *   a minute, never dropped.
 * - A site whose webhook is gone (deleted site, address removed): its pings
 *   are given up. A secret that cannot be read: tried again later.
 * - Every claimed ping ends in exactly one `done` call. A `done` that fails
 *   is logged and the lease runs out: the ping is sent again (at least once).
 */

import { eventEnvelope, nextRetrySeconds, type EventRow } from './signing'

export type ClaimedEvent = EventRow & { site_id: string; tenant_id: string; attempts: number }
export type Target = { kind: 'ok'; url: string; secret: string } | { kind: 'gone' } | { kind: 'no_secret' }
export type PostResult = { ok: boolean; status: number | null; error: string | null }
export type DoneArgs = {
  id: string
  ok: boolean
  status: number | null
  error: string | null
  retrySeconds: number
  giveUp: boolean
}

export type DeliverDeps = {
  target: (siteId: string) => Promise<Target>
  post: (url: string, secret: string, body: string) => Promise<PostResult>
  done: (args: DoneArgs) => Promise<void>
  nowMs: () => number
}

export type DeliverSummary = { claimed: number; delivered: number; retrying: number; dropped: number; skipped: number }

/** Put back for this long when the run ran out of time (not the site's fault). */
export const NOT_SENT_RETRY_S = 60

export async function deliverClaimed(
  events: ClaimedEvent[],
  deps: DeliverDeps,
  opts: { concurrency: number; deadlineMs: number },
): Promise<DeliverSummary> {
  const sum: DeliverSummary = { claimed: events.length, delivered: 0, retrying: 0, dropped: 0, skipped: 0 }
  const bySite = new Map<string, ClaimedEvent[]>()
  for (const e of events) bySite.set(e.site_id, [...(bySite.get(e.site_id) ?? []), e])

  const finish = async (args: DoneArgs) => {
    try {
      await deps.done(args)
    } catch (err) {
      console.error('[storefront.deliver] could not record', args.id, err instanceof Error ? err.message : err)
    }
  }

  const runSite = async (siteId: string, list: ClaimedEvent[]) => {
    let target: Target
    try {
      target = await deps.target(siteId)
    } catch (err) {
      console.error('[storefront.deliver] target', siteId, err instanceof Error ? err.message : err)
      for (const e of list) {
        await finish({ id: e.id, ok: false, status: null, error: 'target_read_failed', retrySeconds: NOT_SENT_RETRY_S, giveUp: false })
        sum.retrying++
      }
      return
    }
    let siteDown = false
    for (const e of list) {
      if (target.kind === 'gone') {
        await finish({ id: e.id, ok: false, status: null, error: 'webhook_removed', retrySeconds: 0, giveUp: true })
        sum.dropped++
        continue
      }
      if (target.kind === 'no_secret') {
        await finish({ id: e.id, ok: false, status: null, error: 'no_secret', retrySeconds: nextRetrySeconds(e.attempts), giveUp: false })
        sum.retrying++
        continue
      }
      if (siteDown) {
        await finish({ id: e.id, ok: false, status: null, error: 'site_down', retrySeconds: nextRetrySeconds(e.attempts), giveUp: false })
        sum.skipped++
        continue
      }
      if (deps.nowMs() >= opts.deadlineMs) {
        await finish({ id: e.id, ok: false, status: null, error: 'not_sent', retrySeconds: NOT_SENT_RETRY_S, giveUp: false })
        sum.skipped++
        continue
      }
      const r = await deps.post(target.url, target.secret, JSON.stringify(eventEnvelope(e)))
      await finish({ id: e.id, ok: r.ok, status: r.status, error: r.error, retrySeconds: nextRetrySeconds(e.attempts), giveUp: false })
      if (r.ok) sum.delivered++
      else sum.retrying++
      if (!r.ok && r.status === null) siteDown = true
    }
  }

  const sites = [...bySite.entries()]
  const lane = async () => {
    for (let next = sites.shift(); next; next = sites.shift()) await runSite(next[0], next[1])
  }
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency) }, lane))
  return sum
}
