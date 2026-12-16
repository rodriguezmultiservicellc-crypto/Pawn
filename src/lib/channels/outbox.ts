/**
 * How a run of the channel outbox goes (patches/0275), with its outside calls
 * passed in so it is tested with the fake adapter and no database. The server
 * wiring is outbox-server.ts (the cron every minute, and the direct kick
 * after a counter sale).
 *
 * - Each claimed row is planned by `planStep` from what the database said AT
 *   CLAIM TIME (the quantity is worked out then: 1 while the channel may sell
 *   the piece, else 0) — a stale number is never sent.
 * - Channels are worked on side by side, each channel's rows one after the
 *   other (a slow channel holds one lane).
 * - Every claimed row ends in exactly ONE `done` call. A `done` that fails is
 *   logged and the 2-minute lease runs out: the row is sent again.
 * - A channel with no adapter yet (C1: Shopify is C2, WooCommerce C3) waits —
 *   not a try, nothing lost. A disconnected channel's work is skipped.
 * - Nothing new starts after `deadlineMs`: what is left waits a minute.
 */

import type { AdapterResult, ChannelAdapter, ChannelConnection, ChannelKind, ChannelProduct, OutboxKind, RemoteIds } from './types'

export type ClaimedWork = {
  id: string
  tenantId: string
  channelId: string
  channelKind: ChannelKind
  channelStatus: string
  listingId: string
  kind: OutboxKind
  attempts: number
  itemId: string
  enabled: boolean
  listingStatus: string
  remote: RemoteIds
  pushedHash: string | null
  /** 1 while the channel may sell the piece, else 0 (channel_outbox_claim). */
  quantity: number
  /** The quantity last sent to the channel (null = never) — the compare-and-swap base (patches/0276). */
  pushedQuantity: number | null
}

export type Step =
  | { do: 'upsert' }
  | { do: 'set_quantity' }
  | { do: 'end' }
  /** Nothing to send (removed since, re-published since, channel disconnected). */
  | { do: 'skip' }
  /** Nothing to send and the listing is over (never created on the channel). */
  | { do: 'ended' }
  | { do: 'wait'; seconds: number; reason: string }

/** No adapter for the channel yet: look again this often (not a try). */
export const NO_ADAPTER_RETRY_S = 900
/** A quantity for a product the channel has not created yet: after the upsert. */
export const NOT_CREATED_RETRY_S = 30
/** Put back when the run ran out of time or could not read what it needs. */
export const NOT_SENT_RETRY_S = 60

export function planStep(w: ClaimedWork, hasAdapter: boolean): Step {
  if (w.channelStatus === 'disconnected') return { do: 'skip' }
  if (!hasAdapter) return { do: 'wait', seconds: NO_ADAPTER_RETRY_S, reason: 'no_adapter' }
  const created = !!w.remote.productId
  if (w.kind === 'upsert_product') {
    if (!w.enabled) return { do: 'skip' }
    // Sold (or hidden) before it was ever created there: never create a sold-out product.
    if (w.quantity === 0 && !created) return { do: 'ended' }
    return { do: 'upsert' }
  }
  if (w.kind === 'set_quantity') {
    if (!created) {
      return w.enabled && w.listingStatus === 'pending'
        ? { do: 'wait', seconds: NOT_CREATED_RETRY_S, reason: 'not_created_yet' }
        : { do: 'skip' }
    }
    return { do: 'set_quantity' }
  }
  // end_listing
  if (w.enabled) return { do: 'skip' }
  if (!created) return { do: 'ended' }
  return { do: 'end' }
}

/** Seconds before trying a failed send again, by tries so far (the database gives up after 24 h). */
export function outboxRetrySeconds(attempts: number): number {
  const steps = [30, 60, 120, 300, 600, 1800, 3600]
  return steps[Math.min(Math.max(attempts, 1), steps.length) - 1]
}

export type DoneResult = 'sent' | 'skipped' | 'ended' | 'wait' | 'failed'

export type OutboxDone = {
  id: string
  result: DoneResult
  error: string | null
  retrySeconds: number
  giveUp: boolean
  remote: RemoteIds | null
  pushedHash: string | null
  pushedQuantity: number | null
}

export type OutboxDeps = {
  adapterFor: (kind: ChannelKind) => ChannelAdapter | null
  connection: (channelId: string) => Promise<ChannelConnection | null>
  /** The piece as a channel product (public view only); null = not shown publicly any more. */
  product: (itemId: string) => Promise<ChannelProduct | null>
  hash: (product: ChannelProduct, quantity: number) => string
  done: (args: OutboxDone) => Promise<void>
  nowMs: () => number
}

export type OutboxSummary = { claimed: number; sent: number; skipped: number; waiting: number; failed: number }

export async function runOutbox(
  rows: readonly ClaimedWork[],
  deps: OutboxDeps,
  opts: { concurrency: number; deadlineMs: number },
): Promise<OutboxSummary> {
  const sum: OutboxSummary = { claimed: rows.length, sent: 0, skipped: 0, waiting: 0, failed: 0 }
  const byChannel = new Map<string, ClaimedWork[]>()
  for (const r of rows) byChannel.set(r.channelId, [...(byChannel.get(r.channelId) ?? []), r])
  const lanes = [...byChannel.entries()]

  const finish = async (args: OutboxDone) => {
    if (args.result === 'sent') sum.sent++
    else if (args.result === 'skipped' || args.result === 'ended') sum.skipped++
    else if (args.result === 'wait') sum.waiting++
    else sum.failed++
    try {
      await deps.done(args)
    } catch (err) {
      console.error('[channels.outbox] could not record', args.id, err instanceof Error ? err.message : err)
    }
  }
  const base = { error: null, retrySeconds: 0, giveUp: false, remote: null, pushedHash: null, pushedQuantity: null }
  const wait = (id: string, seconds: number, reason: string): OutboxDone => ({ ...base, id, result: 'wait', error: reason, retrySeconds: seconds })
  const failed = (w: ClaimedWork, r: Extract<AdapterResult<unknown>, { ok: false }>): OutboxDone => ({
    ...base,
    id: w.id,
    result: 'failed',
    error: r.error.slice(0, 500),
    retrySeconds: outboxRetrySeconds(w.attempts + 1),
    // A refusal is not tried again and again: the listing shows the error.
    giveUp: !r.retryable,
  })

  const runOne = async (w: ClaimedWork, conn: ChannelConnection | null): Promise<OutboxDone> => {
    const adapter = deps.adapterFor(w.channelKind)
    const step = planStep(w, !!adapter && !!conn)
    if (step.do === 'skip') return { ...base, id: w.id, result: 'skipped' }
    if (step.do === 'ended') return { ...base, id: w.id, result: 'ended' }
    if (step.do === 'wait') return wait(w.id, step.seconds, step.reason)
    if (deps.nowMs() >= opts.deadlineMs) return wait(w.id, NOT_SENT_RETRY_S, 'not_sent')
    const a = adapter!
    const c = conn!

    if (step.do === 'set_quantity') {
      const r = await a.setQuantity(c, w.remote, w.quantity, w.pushedQuantity)
      return r.ok ? { ...base, id: w.id, result: 'sent', pushedQuantity: w.quantity } : failed(w, r)
    }
    if (step.do === 'end') {
      const r = await a.endListing(c, w.remote)
      return r.ok ? { ...base, id: w.id, result: 'sent', pushedQuantity: 0 } : failed(w, r)
    }
    // upsert
    let product: ChannelProduct | null
    try {
      product = await deps.product(w.itemId)
    } catch (err) {
      console.error('[channels.outbox] product read', w.itemId, err instanceof Error ? err.message : err)
      return wait(w.id, NOT_SENT_RETRY_S, 'product_read_failed')
    }
    if (!product) {
      // Not shown publicly any more: the quantity row says 0 (or it was never created).
      if (!w.remote.productId) return { ...base, id: w.id, result: 'ended' }
      const r = await a.setQuantity(c, w.remote, 0, w.pushedQuantity)
      return r.ok ? { ...base, id: w.id, result: 'sent', pushedQuantity: 0 } : failed(w, r)
    }
    const hash = deps.hash(product, w.quantity)
    if (w.remote.productId && hash === w.pushedHash) return { ...base, id: w.id, result: 'skipped' }
    const r = await a.upsertProduct(c, w.remote, product, w.quantity, w.pushedQuantity)
    return r.ok
      ? { ...base, id: w.id, result: 'sent', remote: r.value, pushedHash: hash, pushedQuantity: w.quantity }
      : failed(w, r)
  }

  const runChannel = async (channelId: string, list: ClaimedWork[]) => {
    let conn: ChannelConnection | null = null
    try {
      conn = await deps.connection(channelId)
    } catch (err) {
      console.error('[channels.outbox] connection read', channelId, err instanceof Error ? err.message : err)
      for (const w of list) await finish(wait(w.id, NOT_SENT_RETRY_S, 'connection_read_failed'))
      return
    }
    for (const w of list) {
      let out: OutboxDone
      try {
        out = await runOne(w, conn)
      } catch (err) {
        // An adapter that threw: no answer read — a try, tried again.
        out = failed(w, { ok: false, error: err instanceof Error ? err.message : 'adapter_threw', retryable: true })
      }
      await finish(out)
    }
  }

  const lane = async () => {
    for (let next = lanes.shift(); next; next = lanes.shift()) await runChannel(next[0], next[1])
  }
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency) }, lane))
  return sum
}
