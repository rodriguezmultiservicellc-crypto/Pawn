import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { mergedCustomerIds, namesOf } from './server'
import { mayRemoveTouch } from './touches'
import { loggedAsNotSetUp } from '@/lib/comms/set-up'
import {
  eventKey,
  mergeTimeline,
  partLimit,
  shownElsewhere,
  type TimelineCursor,
  type TimelineEvent,
  type TimelinePart,
  type TimelineSource,
} from './timeline'

/**
 * A customer's timeline (CLAUDE.md rule 68): assembled on read, nothing
 * copied. Every query below returns one KIND of event, newest first, at or
 * before the cursor, `partLimit(cursor)` rows — see ./timeline for why that
 * number is enough. Every query filters tenant_id AND the customer (rule 8).
 * A query that fails is a failed SOURCE the screen names; the others show.
 *
 * A text or email a salesperson sent shows ONCE: as their touch, which says
 * who. Its message_log row is shown as a plain message line only when NO
 * touch points at it (the touch could not be written after the message
 * went) — so a message that went is never missing from the timeline.
 *
 * Tables staff read through RLS (sales, returns, layaways, repair tickets,
 * custom quotes, loans, appraisals, message_log) are read with the PERSON's
 * own client, so the timeline never shows what their sign-in could not see.
 * customer_touches, customer_followups, customer_opportunity_events (with
 * its customer_opportunities), customer_wishlist_items,
 * customer_salesperson_events and record_notes have RLS on and NO policy: they are read with the service
 * role — so call this ONLY after the caller checked 'clienteling.use', that
 * the store has the CRM on, and that the customer is this store's.
 */

export type TimelineRow = TimelineEvent & {
  /** The name of `by`. */
  byName: string | null
  /** A logged call or visit this person may remove. */
  removable: boolean
}
export type TimelinePage = { rows: TimelineRow[]; next: TimelineCursor | null; failed: TimelineSource[] }

const TEXT_CUT = 400
const cut = (s: string | null): string | null => (s == null ? null : s.length <= TEXT_CUT ? s : `${s.slice(0, TEXT_CUT - 1)}…`)
const num = (v: unknown): number | null => (v == null ? null : Number(v))

type Answer<R> = PromiseLike<{ data: R[] | null; error: { message: string } | null }>

async function read<R>(source: TimelineSource, query: Answer<R>, toEvent: (row: R) => TimelineEvent | null): Promise<TimelinePart> {
  try {
    const { data, error } = await query
    if (error) {
      console.error(`[clienteling] timeline: ${source} not read`, error.message)
      return { source, ok: false }
    }
    const events: TimelineEvent[] = []
    for (const row of data ?? []) {
      const e = toEvent(row)
      if (e) events.push(e)
    }
    return { source, ok: true, events }
  } catch (e) {
    console.error(`[clienteling] timeline: ${source} not read`, e instanceof Error ? e.message : e)
    return { source, ok: false }
  }
}

function event(
  source: TimelineSource,
  id: string,
  what: string,
  at: string | null,
  more: Partial<Pick<TimelineEvent, 'ref' | 'href' | 'amount' | 'text' | 'by' | 'detail'>> = {},
): TimelineEvent | null {
  if (!at) return null
  return { key: eventKey(source, id, what), at, source, what, ref: null, href: null, amount: null, text: null, by: null, detail: {}, ...more }
}

export async function loadCustomerTimeline(a: {
  /** The person's own sign-in. */
  supabase: SupabaseClient<Database>
  tenantId: string
  customerId: string
  userId: string
  /** 'clienteling.manage' */
  canManage: boolean
  modules: { pawn: boolean; repair: boolean; retail: boolean }
  /** 'appraisals.use' */
  canAppraisals: boolean
  cursor: TimelineCursor | null
}): Promise<TimelinePage> {
  const { supabase, tenantId: t, customerId: c } = a
  const admin = createAdminClient()
  const before = a.cursor?.at ?? null
  const L = partLimit(a.cursor)
  const desc = { ascending: false } as const
  const jobs: Promise<TimelinePart>[] = []
  /**
   * Keys of Sales CRM messages that a touch already shows, kept THROUGH the
   * merge and dropped from the page after it (see the message source below).
   */
  const shownAsTouch = new Set<string>()

  if (a.modules.retail) {
    {
      // A sale counts the day it was COMPLETED. A layaway's sale completes when it is paid off.
      let q = supabase
        .from('sales')
        .select('id, sale_number, sale_kind, total, completed_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not('completed_at', 'is', null)
      if (before) q = q.lte('completed_at', before)
      jobs.push(
        read('sale', q.order('completed_at', desc).order('id', desc).limit(L), (r) =>
          event(
            'sale',
            r.id,
            r.sale_kind === 'layaway' ? 'layaway_completed' : r.sale_kind === 'metal' ? 'metal_completed' : 'completed',
            r.completed_at,
            { ref: r.sale_number, href: `/pos/sales/${r.id}`, amount: num(r.total) },
          ),
        ),
      )
    }
    {
      let q = supabase
        .from('sales')
        .select('id, sale_number, total, voided_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not('voided_at', 'is', null)
      if (before) q = q.lte('voided_at', before)
      jobs.push(
        read('sale', q.order('voided_at', desc).order('id', desc).limit(L), (r) =>
          event('sale', r.id, 'voided', r.voided_at, { ref: r.sale_number, href: `/pos/sales/${r.id}`, amount: num(r.total) }),
        ),
      )
    }
    {
      // A return has no customer of its own: it is its sale's.
      let q = supabase
        .from('returns')
        .select('id, return_number, refunded_total, created_at, sale_id, sales!inner(customer_id)')
        .eq('tenant_id', t)
        .eq('sales.customer_id', c)
        .is('deleted_at', null)
      if (before) q = q.lte('created_at', before)
      jobs.push(
        read('return', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
          event('return', r.id, 'issued', r.created_at, { ref: r.return_number, href: `/pos/sales/${r.sale_id}`, amount: num(r.refunded_total) }),
        ),
      )
    }
    {
      let q = supabase
        .from('returns')
        .select('id, return_number, refunded_total, voided_at, sale_id, sales!inner(customer_id)')
        .eq('tenant_id', t)
        .eq('sales.customer_id', c)
        .is('deleted_at', null)
        .not('voided_at', 'is', null)
      if (before) q = q.lte('voided_at', before)
      jobs.push(
        read('return', q.order('voided_at', desc).order('id', desc).limit(L), (r) =>
          event('return', r.id, 'undone', r.voided_at, { ref: r.return_number, href: `/pos/sales/${r.sale_id}`, amount: num(r.refunded_total) }),
        ),
      )
    }
    {
      let q = supabase
        .from('layaways')
        .select('id, layaway_number, total_due, created_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
      if (before) q = q.lte('created_at', before)
      jobs.push(
        read('layaway', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
          event('layaway', r.id, 'opened', r.created_at, { ref: r.layaway_number, href: `/pos/layaways/${r.id}`, amount: num(r.total_due) }),
        ),
      )
    }
    {
      let q = supabase
        .from('layaways')
        .select('id, layaway_number, total_due, cancelled_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not('cancelled_at', 'is', null)
      if (before) q = q.lte('cancelled_at', before)
      jobs.push(
        read('layaway', q.order('cancelled_at', desc).order('id', desc).limit(L), (r) =>
          event('layaway', r.id, 'cancelled', r.cancelled_at, { ref: r.layaway_number, href: `/pos/layaways/${r.id}`, amount: num(r.total_due) }),
        ),
      )
    }
  }

  if (a.modules.repair) {
    {
      let q = supabase
        .from('repair_tickets')
        .select('id, ticket_number, title, created_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .neq('status', 'voided')
      if (before) q = q.lte('created_at', before)
      jobs.push(
        read('repair', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
          event('repair', r.id, 'dropped_off', r.created_at, { ref: r.ticket_number, href: `/repair/${r.id}`, text: r.title || null }),
        ),
      )
    }
    {
      let q = supabase
        .from('repair_tickets')
        .select('id, ticket_number, title, paid_amount, picked_up_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not('picked_up_at', 'is', null)
      if (before) q = q.lte('picked_up_at', before)
      jobs.push(
        read('repair', q.order('picked_up_at', desc).order('id', desc).limit(L), (r) =>
          event('repair', r.id, 'picked_up', r.picked_up_at, {
            ref: r.ticket_number,
            href: `/repair/${r.id}`,
            amount: num(r.paid_amount),
            text: r.title || null,
          }),
        ),
      )
    }
    // Custom quotes: one query per moment (sent / accepted / declined).
    for (const [what, column] of [
      ['sent', 'sent_at'],
      ['accepted', 'accepted_at'],
      ['declined', 'declined_at'],
    ] as const) {
      let q = supabase
        .from('custom_quotes')
        .select('id, quote_number, price_total, sent_at, accepted_at, declined_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .not(column, 'is', null)
      if (before) q = q.lte(column, before)
      jobs.push(
        read('quote', q.order(column, desc).order('id', desc).limit(L), (r) =>
          event('quote', r.id, what, r[column], { ref: r.quote_number, href: `/repair/quotes/${r.id}`, amount: num(r.price_total) }),
        ),
      )
    }
  }

  if (a.modules.pawn) {
    {
      let q = supabase
        .from('loans')
        .select('id, ticket_number, principal, created_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .neq('status', 'voided')
      if (before) q = q.lte('created_at', before)
      jobs.push(
        read('loan', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
          event('loan', r.id, 'issued', r.created_at, { ref: r.ticket_number, href: `/pawn/${r.id}`, amount: num(r.principal) }),
        ),
      )
    }
    {
      // When a ticket closed is loans.updated_at — the clock the retention
      // rule reads (rule 22: an imported loan keeps its real closing time there).
      let q = supabase
        .from('loans')
        .select('id, ticket_number, principal, status, updated_at')
        .eq('tenant_id', t)
        .eq('customer_id', c)
        .is('deleted_at', null)
        .in('status', ['redeemed', 'forfeited'])
      if (before) q = q.lte('updated_at', before)
      jobs.push(
        read('loan', q.order('updated_at', desc).order('id', desc).limit(L), (r) =>
          event('loan', r.id, r.status === 'forfeited' ? 'forfeited' : 'redeemed', r.updated_at, {
            ref: r.ticket_number,
            href: `/pawn/${r.id}`,
            amount: num(r.principal),
          }),
        ),
      )
    }
  }

  if (a.canAppraisals) {
    let q = supabase
      .from('appraisals')
      .select('id, appraisal_number, appraised_value, finalized_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .is('deleted_at', null)
      .eq('status', 'finalized')
      .not('finalized_at', 'is', null)
    if (before) q = q.lte('finalized_at', before)
    jobs.push(
      read('appraisal', q.order('finalized_at', desc).order('id', desc).limit(L), (r) =>
        event('appraisal', r.id, 'finalized', r.finalized_at, {
          ref: r.appraisal_number,
          href: `/appraisals/${r.id}`,
          amount: num(r.appraised_value),
        }),
      ),
    )
  }

  jobs.push(
    (async (): Promise<TimelinePart> => {
      // Every message sent to the customer. A salesperson's own text or email
      // ('clienteling_message') normally shows as their TOUCH (below), which
      // says who — its row here is shown only when NO touch points at it.
      //
      // The rows a touch already shows cannot be left out by the query
      // (customer_touches has no policy and is not joined here), and they
      // are never simply dropped from an answer that was cut at the limit:
      // `shownElsewhere` (./timeline, tested) says why and what to do.
      try {
        let q = supabase
          .from('message_log')
          .select('id, kind, channel, status, body_rendered, created_at')
          .eq('tenant_id', t)
          .eq('customer_id', c)
        if (before) q = q.lte('created_at', before)
        const { data, error } = await q.order('created_at', desc).order('id', desc).limit(L)
        if (error) {
          console.error('[clienteling] timeline: message not read', error.message)
          return { source: 'message', ok: false }
        }
        const rows = data ?? []
        const typed = rows.filter((r) => r.kind === 'clienteling_message').map((r) => r.id)
        const touched = new Set<string>()
        if (typed.length > 0) {
          // RLS on, NO policy: the service role, this store and this customer only.
          const found = await admin
            .from('customer_touches')
            .select('message_log_id')
            .eq('tenant_id', t)
            .eq('customer_id', c)
            .in('message_log_id', typed)
          if (found.error) {
            // Not knowing which ones a touch shows is not "none": the source failed (rule 53).
            console.error('[clienteling] timeline: message not read (touches of sent messages)', found.error.message)
            return { source: 'message', ok: false }
          }
          for (const x of found.data ?? []) if (x.message_log_id) touched.add(x.message_log_id)
        }
        const all: TimelineEvent[] = []
        const byTouch = new Set<string>()
        for (const r of rows) {
          const e = event('message', r.id, 'sent', r.created_at, {
            text: cut(r.body_rendered),
            detail: { kind: r.kind, channel: r.channel, status: r.status },
          })
          if (!e) continue
          if (touched.has(r.id)) byTouch.add(e.key)
          all.push(e)
        }
        // Fewer rows than asked for = everything this source has at or before the cursor.
        const split = shownElsewhere(all, (e) => byTouch.has(e.key), rows.length < L)
        for (const key of split.dropAfterMerge) shownAsTouch.add(key)
        return { source: 'message', ok: true, events: split.events }
      } catch (e) {
        console.error('[clienteling] timeline: message not read', e instanceof Error ? e.message : e)
        return { source: 'message', ok: false }
      }
    })(),
  )
  {
    let q = admin
      .from('customer_touches')
      .select('id, kind, outcome, body, message_log_id, by_user, created_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .is('deleted_at', null)
    if (before) q = q.lte('created_at', before)
    jobs.push(
      read('touch', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
        event('touch', r.id, r.kind, r.created_at, {
          text: cut(r.body),
          by: r.by_user,
          detail: { touchId: r.id, outcome: r.outcome, messageLogId: r.message_log_id },
        }),
      ),
    )
  }
  {
    let q = admin
      .from('customer_followups')
      .select('id, title, status, outcome, closed_at, closed_by, rule_key, rule_vars')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .neq('status', 'open')
    if (before) q = q.lte('closed_at', before)
    jobs.push(
      read('followup', q.order('closed_at', desc).order('id', desc).limit(L), (r) =>
        event('followup', r.id, r.status === 'done' ? 'done' : 'dismissed', r.closed_at, {
          text: r.outcome,
          by: r.closed_by,
          // A program-made title is drawn in the reader's language (patches/0251); the vars travel as JSON text.
          detail: { title: r.title, ruleKey: r.rule_key, ruleVars: r.rule_vars ? JSON.stringify(r.rule_vars) : null },
        }),
      ),
    )
  }
  {
    // An opportunity's stage moves (patches/0247), written only by the database.
    // The title, value and lost reason are the opportunity's as they stand now.
    let q = admin
      .from('customer_opportunity_events')
      .select('id, from_stage, to_stage, by_user, created_at, customer_opportunities(title, estimated_value, lost_reason)')
      .eq('tenant_id', t)
      .eq('customer_id', c)
    if (before) q = q.lte('created_at', before)
    jobs.push(
      read('opportunity', q.order('created_at', desc).order('id', desc).limit(L), (r) => {
        const o = Array.isArray(r.customer_opportunities) ? r.customer_opportunities[0] : r.customer_opportunities
        const what = r.from_stage === null ? 'opened' : r.to_stage === 'won' ? 'won' : r.to_stage === 'lost' ? 'lost' : 'moved'
        return event('opportunity', r.id, what, r.created_at, {
          text: o?.title ?? null,
          amount: what === 'opened' || what === 'won' ? num(o?.estimated_value) : null,
          by: r.by_user,
          detail: { from: r.from_stage, to: r.to_stage, reason: what === 'lost' ? o?.lost_reason ?? null : null },
        })
      }),
    )
  }
  {
    // The wish list (patches/0248): added, removed, got it. Each moment is its own query.
    const wishes = () => admin.from('customer_wishlist_items')
    let added = wishes()
      .select('id, description, occasion, price_when_added, added_by, created_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
    if (before) added = added.lte('created_at', before)
    jobs.push(
      read('wishlist', added.order('created_at', desc).order('id', desc).limit(L), (r) =>
        event('wishlist', r.id, 'added', r.created_at, {
          text: r.description,
          amount: num(r.price_when_added),
          by: r.added_by,
          detail: { occasion: r.occasion },
        }),
      ),
    )
    let removed = wishes()
      .select('id, description, removed_by, removed_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .not('removed_at', 'is', null)
    if (before) removed = removed.lte('removed_at', before)
    jobs.push(
      read('wishlist', removed.order('removed_at', desc).order('id', desc).limit(L), (r) =>
        event('wishlist', r.id, 'removed', r.removed_at, { text: r.description, by: r.removed_by }),
      ),
    )
    let got = wishes()
      .select('id, description, fulfilled_by, fulfilled_at, fulfilled_sale_id, sales(sale_number)')
      .eq('tenant_id', t)
      .eq('customer_id', c)
      .not('fulfilled_at', 'is', null)
    if (before) got = got.lte('fulfilled_at', before)
    jobs.push(
      read('wishlist', got.order('fulfilled_at', desc).order('id', desc).limit(L), (r) => {
        const s = Array.isArray(r.sales) ? r.sales[0] : r.sales
        return event('wishlist', r.id, 'fulfilled', r.fulfilled_at, {
          text: r.description,
          by: r.fulfilled_by,
          ref: s?.sale_number ?? null,
          href: r.fulfilled_sale_id ? `/pos/sales/${r.fulfilled_sale_id}` : null,
        })
      }),
    )
  }
  {
    let q = admin
      .from('customer_salesperson_events')
      .select('id, how, from_user, to_user, by_user, reason, created_at')
      .eq('tenant_id', t)
      .eq('customer_id', c)
    if (before) q = q.lte('created_at', before)
    jobs.push(
      read('assignment', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
        event('assignment', r.id, 'changed', r.created_at, {
          text: r.reason,
          by: r.by_user,
          detail: { how: r.how, from: r.from_user, to: r.to_user },
        }),
      ),
    )
  }
  jobs.push(
    (async (): Promise<TimelinePart> => {
      // The notes of records merged into this customer were never moved: read them alongside.
      let ids: string[]
      try {
        ids = [c, ...(await mergedCustomerIds(t, c))]
      } catch (e) {
        console.error('[clienteling] timeline: note not read', e instanceof Error ? e.message : e)
        return { source: 'note', ok: false }
      }
      let q = admin
        .from('record_notes')
        .select('id, body, created_by, created_at')
        .eq('tenant_id', t)
        .eq('record_kind', 'customer')
        .in('record_id', ids)
        .is('deleted_at', null)
      if (before) q = q.lte('created_at', before)
      return read('note', q.order('created_at', desc).order('id', desc).limit(L), (r) =>
        event('note', r.id, 'added', r.created_at, { text: cut(r.body), by: r.created_by }),
      )
    })(),
  )

  const merged = mergeTimeline(await Promise.all(jobs), a.cursor)
  const failed = [...merged.failed]
  // The page, without the Sales CRM messages a touch already shows. The
  // cursor (`merged.next`) was worked out WITH them, so nothing older is skipped.
  const events = merged.events.filter((e) => !shownAsTouch.has(e.key))

  // The words and the delivery of the texts / emails people sent, for this
  // page only. The ids come from THIS customer's touches (read above by
  // tenant + customer); the message itself is matched by tenant + id, not by
  // customer: a merge moves a touch to the kept customer, its message_log
  // row keeps the merged record's id.
  const messageIds = events.map((e) => e.detail.messageLogId).filter((id): id is string => !!id)
  const messages = new Map<string, { status: string; body: string; notSetUp: boolean }>()
  if (messageIds.length > 0) {
    const { data, error } = await admin
      .from('message_log')
      .select('id, status, body_rendered, error_text')
      .eq('tenant_id', t)
      .in('id', messageIds)
    if (error) {
      console.error('[clienteling] timeline: sent messages not read', error.message)
      if (!failed.includes('message')) failed.push('message')
    }
    for (const m of data ?? []) {
      // Failed because the store had no email / texting set up: nothing was sent, and no service refused it.
      messages.set(m.id, { status: m.status, body: m.body_rendered, notSetUp: m.status === 'failed' && loggedAsNotSetUp(m.error_text) })
    }
  }

  const people = new Set<string>()
  for (const e of events) {
    if (e.by) people.add(e.by)
    if (e.source === 'assignment') {
      if (e.detail.from) people.add(e.detail.from)
      if (e.detail.to) people.add(e.detail.to)
    }
  }
  const names = await namesOf([...people])
  const nameOf = (id: string | null) => (id ? names.get(id) ?? '—' : null)

  const rows = events.map((e): TimelineRow => {
    let text = e.text
    let detail = e.detail
    const sent = e.source === 'touch' && e.detail.messageLogId ? messages.get(e.detail.messageLogId) : undefined
    if (sent) {
      text = cut(sent.body)
      detail = { ...detail, status: sent.status, notSetUp: sent.notSetUp ? 'yes' : null }
    }
    if (e.source === 'assignment') detail = { ...detail, from: nameOf(e.detail.from), to: nameOf(e.detail.to) }
    return {
      ...e,
      text,
      detail,
      byName: nameOf(e.by),
      removable: e.source === 'touch' && mayRemoveTouch({ kind: e.what, byUser: e.by, userId: a.userId, canManage: a.canManage }),
    }
  })
  return { rows, next: merged.next, failed }
}
