'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { dispatchMessage, type DispatchResult } from '@/lib/comms/dispatch'
import { buildUnsubscribeUrl, ensureUnsubscribeToken } from '@/lib/email/campaigns'
import { actableFollowup, clientelingScope, closeOpenFollowup, isUuid, type ClientelingScope } from '@/lib/clienteling/followup-writes'
import { loadMessageParty, type MessageParty } from '@/lib/clienteling/contact-server'
import { loadCustomerTimeline, type TimelinePage } from '@/lib/clienteling/timeline-server'
import { tsSortKey } from '@/lib/clienteling/timeline'
import {
  cleanClientMessage,
  messageBlock,
  withEmailEnding,
  withTextEnding,
  type MessageBlock,
  type MessageChannelChoice,
  type MessageError,
} from '@/lib/clienteling/messages'
import { cleanTouch, followupOutcomeFrom, mayRemoveTouch, type TouchError } from '@/lib/clienteling/touches'

/**
 * Contacts of the Sales CRM (patches/0245; CLAUDE.md rules 39 and 68):
 * logging a call or visit, sending a typed text or email, the timeline.
 * Permission: 'clienteling.use' (removing someone else's logged call or
 * visit: 'clienteling.manage').
 *
 * A text or email goes ONLY through dispatchMessage. `messageBlock` decides
 * first (do not contact, banned, the yes to marketing, the yes to texts, a
 * phone or an email on file); dispatch checks text consent again on its own.
 *
 * A send ends one of three ways, and the touch says which: 'sent', 'failed'
 * (the service REFUSED it) or 'unknown' (the request went and no answer was
 * read — `uncertain` on dispatch's answer; patches/0246). 'unknown' is never
 * told as "not sent": the answer is `send_unknown` and the follow-up stays open.
 *
 * Once a contact is written or a message is with the service, nothing after
 * it may fail the action: the answer is still ok, with `followup:
 * 'still_open'` when its follow-up could not be marked done — a person told
 * "failed" would log or send it a second time.
 */

export type ContactActionError = 'off' | 'not_found' | 'not_allowed' | 'taken' | 'closed' | 'failed'
/** What became of the follow-up the contact was for: none asked, marked done, or left open because it changed meanwhile. */
export type FollowupNote = 'none' | 'closed' | 'still_open'

function refresh(customerId: string) {
  revalidatePath('/clienteling')
  revalidatePath('/clienteling/team')
  revalidatePath('/dashboard')
  revalidatePath(`/customers/${customerId}`)
  revalidatePath(`/customers/${customerId}/sales-crm`)
}

/**
 * The follow-up to mark done with this contact — open, the person's to act
 * on, still whose the page showed, and THIS customer's — or why not.
 * `f: null` = none was asked.
 */
async function followupFor(s: ClientelingScope, customerId: string, followupId: string | null, expectedAssignedTo: string | null) {
  if (followupId === null) return { ok: true as const, f: null }
  const a = await actableFollowup(s, followupId, expectedAssignedTo)
  if (!a.ok) return a
  if (a.f.customer_id !== customerId) return { ok: false as const, error: 'not_found' as const }
  return { ok: true as const, f: a.f }
}

/**
 * Marks the contact's follow-up done AFTER the contact is written / the
 * message went. It never throws: by now the contact exists, so a follow-up
 * that changed meanwhile (or could not be written) is 'still_open', not an
 * error of the whole step.
 */
async function closeFor(
  s: ClientelingScope,
  f: { id: string; assigned_to: string | null } | null,
  outcome: string | null,
): Promise<FollowupNote> {
  if (!f) return 'none'
  try {
    const closed = await closeOpenFollowup(s, f, 'done', outcome)
    return closed.ok ? 'closed' : 'still_open'
  } catch (e) {
    console.error('[clienteling] follow-up not closed after a contact', e instanceof Error ? e.message : e)
    return 'still_open'
  }
}

export async function logTouchAction(input: {
  customerId: string
  kind: string
  outcome: string
  body: string
  /** A follow-up to mark done in the same step, and who had it on the page. */
  followupId: string | null
  expectedAssignedTo: string | null
}): Promise<{ ok: true; followup: FollowupNote } | { ok: false; error: ContactActionError | TouchError }> {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!isUuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanTouch(input)
  if (!clean.ok) return clean
  const { data: customer, error: cErr } = await s.admin
    .from('customers')
    .select('id')
    .eq('id', input.customerId)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (cErr) return { ok: false, error: 'failed' }
  if (!customer) return { ok: false, error: 'not_found' }
  // Checked BEFORE anything is written: a follow-up that changed hands refuses the whole step.
  const target = await followupFor(s, customer.id, input.followupId, input.expectedAssignedTo)
  if (!target.ok) return target

  const { data, error } = await s.admin
    .from('customer_touches')
    .insert({
      tenant_id: s.tenantId,
      customer_id: customer.id,
      followup_id: target.f?.id ?? null,
      kind: clean.value.kind,
      outcome: clean.value.outcome,
      body: clean.value.body,
      by_user: s.userId,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[clienteling] log contact', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_touches',
    recordId: data.id,
    changes: { customer_id: customer.id, kind: clean.value.kind, outcome: clean.value.outcome, followup_id: target.f?.id ?? null },
  })

  const followup = await closeFor(s, target.f, followupOutcomeFrom(clean.value.body))
  refresh(customer.id)
  return { ok: true, followup }
}

/** Removes a logged call or visit, once. Its own author, or 'clienteling.manage'. A sent message: never. */
export async function removeTouchAction(input: {
  touchId: string
}): Promise<{ ok: true } | { ok: false; error: 'off' | 'not_found' | 'not_removable' | 'failed' }> {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!isUuid(input.touchId)) return { ok: false, error: 'not_found' }
  const { data: touch, error } = await s.admin
    .from('customer_touches')
    .select('id, customer_id, kind, by_user, deleted_at')
    .eq('id', input.touchId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!touch || touch.deleted_at) return { ok: false, error: 'not_found' }
  if (!mayRemoveTouch({ kind: touch.kind, byUser: touch.by_user, userId: s.userId, canManage: s.canManage })) {
    return { ok: false, error: 'not_removable' }
  }
  const { data: removed, error: uErr } = await s.admin
    .from('customer_touches')
    .update({ deleted_at: new Date().toISOString(), deleted_by: s.userId })
    .eq('id', touch.id)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .select('id')
  if (uErr) {
    console.error('[clienteling] remove contact', uErr.message)
    return { ok: false, error: 'failed' }
  }
  if (!removed || removed.length === 0) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'soft_delete',
    tableName: 'customer_touches',
    recordId: touch.id,
    changes: { customer_id: touch.customer_id, kind: touch.kind },
  })
  refresh(touch.customer_id)
  return { ok: true }
}

/**
 * 'send_unknown': nobody knows whether the message went — sending threw, or
 * the text / email service never confirmed. Never told as "not sent".
 * 'send_failed': the service refused it.
 */
export type SendError = ContactActionError | MessageError | MessageBlock | 'send_failed' | 'send_unknown'

/** Why dispatchMessage refused, in the Sales CRM's words. */
function refusalOf(reason: Extract<DispatchResult, { ok: false }>['reason'], channel: MessageChannelChoice): SendError {
  switch (reason) {
    case 'no_text_consent':
      return 'no_text_consent'
    case 'opted_out_preference':
      return 'no_contact'
    case 'no_destination':
      return channel === 'sms' ? 'no_phone' : 'no_email'
    case 'customer_not_found':
      return 'not_found'
    case 'provider_failed':
      return 'send_failed'
    default:
      return 'failed'
  }
}

export async function sendClientMessageAction(input: {
  customerId: string
  channel: string
  subject: string
  body: string
  /** A follow-up to mark done once the message went, and who had it on the page. */
  followupId: string | null
  expectedAssignedTo: string | null
}): Promise<
  | { ok: true; channel: MessageChannelChoice; followup: FollowupNote }
  | { ok: false; error: SendError }
> {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!isUuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanClientMessage(input)
  if (!clean.ok) return clean
  const { channel, body } = clean.value
  // An email never goes without a subject. `cleanClientMessage` already
  // refuses an empty one; checked here too because dispatchMessage sends the
  // subject it is given, unchecked. A text has none.
  const subject = channel === 'email' ? (clean.value.subject ?? '').trim() : null
  if (subject === '') return { ok: false, error: 'subject_required' }

  let party: MessageParty | null
  try {
    party = await loadMessageParty(s.tenantId, input.customerId)
  } catch (e) {
    console.error('[clienteling] send message', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
  if (!party) return { ok: false, error: 'not_found' }
  const block = messageBlock(channel, party.facts)
  if (block) return { ok: false, error: block }

  // Checked BEFORE the message goes: a follow-up that changed hands refuses the whole step.
  const target = await followupFor(s, party.customer.id, input.followupId, input.expectedAssignedTo)
  if (!target.ok) return target

  // What goes out: the person's words, then what the program adds.
  let words: string
  if (channel === 'sms') {
    words = withTextEnding(body, party.customer.language, party.shop.phone)
  } else {
    // A marketing email never goes without the line that stops it.
    const token = await ensureUnsubscribeToken(party.customer.id, party.customer.unsubscribeToken)
    if (!token) return { ok: false, error: 'failed' }
    words = withEmailEnding(body, party.customer.language, party.shop.name, buildUnsubscribeUrl(token))
  }

  let res: DispatchResult
  try {
    res = await dispatchMessage({
      tenantId: s.tenantId,
      customerId: party.customer.id,
      kind: 'clienteling_message',
      automatic: false,
      channelOverride: channel,
      typed: { subject, body: words },
    })
  } catch (e) {
    // It may have reached the service before it threw: the screen says so,
    // and the person checks the timeline before sending again.
    console.error('[clienteling] send message: dispatch threw', e instanceof Error ? e.message : e)
    return { ok: false, error: 'send_unknown' }
  }

  // The request went and the service's answer was never read: it may be with
  // the customer. Not "sent", and never "not sent".
  const uncertain = !res.ok && res.reason === 'provider_failed' && res.uncertain === true

  // It reached the text / email service (sent, refused by it, or nobody
  // knows): the timeline says who.
  if (res.messageLogId) {
    const kind = channel === 'sms' ? 'text' : 'email'
    const outcome = res.ok ? 'sent' : uncertain ? 'unknown' : 'failed'
    let noted = false
    try {
      const { data: touch, error } = await s.admin
        .from('customer_touches')
        .insert({
          tenant_id: s.tenantId,
          customer_id: party.customer.id,
          followup_id: target.f?.id ?? null,
          kind,
          outcome,
          message_log_id: res.messageLogId,
          by_user: s.userId,
        })
        .select('id')
        .single()
      if (error || !touch) {
        // The message is in message_log either way; only "who" is missing.
        console.error('[clienteling] message sent but not noted', error?.message)
      } else {
        noted = true
        await logAudit({
          tenantId: s.tenantId,
          userId: s.userId,
          action: 'create',
          tableName: 'customer_touches',
          recordId: touch.id,
          changes: { customer_id: party.customer.id, kind, outcome, message_log_id: res.messageLogId, followup_id: target.f?.id ?? null },
        })
      }
    } catch (e) {
      // Never out of the action: the message may already be with the customer.
      console.error('[clienteling] message sent but not noted', e instanceof Error ? e.message : e)
    }
    if (!noted) {
      // No touch says who: the send still has an author on record (never its
      // words). The timeline shows the message_log row itself, without a name.
      await logAudit({
        tenantId: s.tenantId,
        userId: s.userId,
        action: 'create',
        tableName: 'message_log',
        recordId: res.messageLogId,
        changes: {
          customer_id: party.customer.id,
          kind,
          outcome,
          followup_id: target.f?.id ?? null,
          touch: 'not_written',
        },
      })
    }
  }

  if (!res.ok) {
    refresh(party.customer.id)
    if (uncertain) {
      // The follow-up stays open: nobody knows that the message went.
      console.error('[clienteling] send message: the service did not confirm', res.error)
      return { ok: false, error: 'send_unknown' }
    }
    const error = refusalOf(res.reason, channel)
    // The service's own words are English and for the log, not for the screen (rule 6).
    if (error === 'send_failed') console.error('[clienteling] send message: refused by the service', res.error)
    return { ok: false, error }
  }

  // The message went. Whatever happens to the follow-up, the answer is "sent".
  const followup = await closeFor(s, target.f, null)
  refresh(party.customer.id)
  return { ok: true, channel, followup }
}

const cursorSchema = z
  .object({ at: z.string().max(40), seen: z.array(z.string().max(120)).max(500) })
  .nullable()

/** One page of a customer's timeline. A read; it writes nothing. */
export async function loadTimelineAction(input: {
  customerId: string
  cursor: { at: string; seen: string[] } | null
}): Promise<{ ok: true; page: TimelinePage } | { ok: false; error: 'off' | 'not_found' | 'failed' }> {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!isUuid(input.customerId)) return { ok: false, error: 'not_found' }
  const cursor = cursorSchema.safeParse(input.cursor ?? null)
  if (!cursor.success || (cursor.data !== null && tsSortKey(cursor.data.at) === '')) return { ok: false, error: 'failed' }

  const [customer, tenant] = await Promise.all([
    s.admin.from('customers').select('id').eq('id', input.customerId).eq('tenant_id', s.tenantId).is('deleted_at', null).maybeSingle(),
    s.admin.from('tenants').select('has_pawn, has_repair, has_retail').eq('id', s.tenantId).maybeSingle(),
  ])
  if (customer.error || tenant.error || !tenant.data) return { ok: false, error: 'failed' }
  if (!customer.data) return { ok: false, error: 'not_found' }
  try {
    const page = await loadCustomerTimeline({
      supabase: s.supabase,
      tenantId: s.tenantId,
      customerId: customer.data.id,
      userId: s.userId,
      canManage: s.canManage,
      modules: { pawn: tenant.data.has_pawn, repair: tenant.data.has_repair, retail: tenant.data.has_retail },
      canAppraisals: s.can('appraisals.use'),
      cursor: cursor.data,
    })
    return { ok: true, page }
  } catch (e) {
    console.error('[clienteling] timeline', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}
