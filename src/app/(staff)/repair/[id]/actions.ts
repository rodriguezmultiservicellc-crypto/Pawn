'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import type { PermissionKey } from '@/lib/permissions/catalog'
import {
  ALLOWED_REPAIR_PHOTO_MIME_TYPES,
  ALLOWED_REPAIR_SIGNATURE_MIME_TYPES,
  MAX_REPAIR_PHOTO_BYTES,
  MAX_REPAIR_SIGNATURE_BYTES,
  repairAbandonSchema,
  repairAddNoteSchema,
  repairAddPartSchema,
  repairAddPhotoSchema,
  repairAddStoneSchema,
  repairApproveQuoteSchema,
  repairAssignSchema,
  repairCollectDepositSchema,
  repairCompleteSchema,
  repairNeedsPartsSchema,
  repairPartsReceivedSchema,
  repairPickupSchema,
  repairQuoteSchema,
  repairSetCaptionSchema,
  repairStartWorkSchema,
  repairTimeStartSchema,
  repairTimeStopSchema,
  repairVoidSchema,
} from '@/lib/validations/repair'
import { envelopeNumberSchema } from '@/lib/validations/envelope'
import {
  REPAIR_PHOTOS_BUCKET,
  deleteFromBucket,
  uploadToBucket,
} from '@/lib/supabase/storage'
import { extensionForUpload as pickExt, resolveUploadMime } from '@/lib/uploads/mime'
import { prepareUpload } from '@/lib/uploads/convert'
import { logAudit } from '@/lib/audit'
import { addDaysIso } from '@/lib/pawn/math'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import {
  canTransition,
  shouldOpenTimerOnEnter,
  shouldStopTimerOnLeave,
} from '@/lib/repair/workflow'
import { computeBalanceDue, lineTotalCost, r4 } from '@/lib/repair/billing'
import { notifyRepairReadyIfEnabled } from '@/lib/repair/notify'
import { applyRepairQuote, approveRepairQuote } from '@/lib/repair/quote'
import { planTenders } from '@/lib/pos/tenders'
import type { RpcTenderLine } from '@/lib/pos/money-types'
import { loadPaymentTypes } from '@/lib/pos/payment-types-server'
import type {
  RepairStatus,
  RepairTicketUpdate,
  RepairTimeLogUpdate,
} from '@/types/database-aliases'

export type ActionResult = { error?: string; ok?: boolean }

/**
 * Every item on the ticket was weighed in by the technician (patches/0132):
 * no time goes on a piece nobody checked. A ticket without items passes.
 */
async function itemsReceived(supabase: AdminLikeClient, tenantId: string, ticketId: string): Promise<boolean> {
  const { count } = await supabase
    .from('repair_ticket_line_items')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('ticket_id', ticketId)
    .is('deleted_at', null)
    .is('received_at', null)
  return (count ?? 0) === 0
}

/** A timer never starts on these. */
const TIMER_CLOSED_STATUSES: ReadonlySet<RepairStatus> = new Set(['picked_up', 'abandoned', 'voided'])

function newUuid(): string {
  return crypto.randomUUID()
}

async function resolveTicketScope(
  ticketId: string,
  permission: PermissionKey = 'repair.tickets',
) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: ticket } = await ctx.supabase
    .from('repair_tickets')
    .select(
      // assigned_to / assigned_at / claimed_at added in 0023; needed for
      // claim authorization + auto-timer flow.
      'id, tenant_id, customer_id, service_type, status, is_locked, quote_amount, deposit_amount, paid_amount, item_description, ticket_number, assigned_to, assigned_at, claimed_at',
    )
    .eq('id', ticketId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!ticket) redirect('/repair')
  const { supabase, userId, permissions } = await requirePermission(
    ticket.tenant_id,
    permission,
  )
  return { ticket, supabase, userId, permissions, tenantId: ticket.tenant_id }
}

// ── Auto-timer helpers (used by claim / QA-return / parts-received and
// the in_progress-out transitions). Idempotent: openTimerForTech is a
// no-op if a timer is already running for this tech on this ticket;
// stopRunningTimers is a no-op if no timers are running. ──────────────

type AdminLikeClient = Awaited<ReturnType<typeof requirePermission>>['supabase']

async function openTimerForTech(args: {
  supabase: AdminLikeClient
  tenantId: string
  ticketId: string
  techUserId: string
  reason: 'claim' | 'parts_received' | 'qa_returned' | 'manual'
}): Promise<void> {
  const { data: existing } = await args.supabase
    .from('repair_time_logs')
    .select('id')
    .eq('ticket_id', args.ticketId)
    .eq('technician_id', args.techUserId)
    .is('stopped_at', null)
    .maybeSingle()
  if (existing) return
  // One job at a time (as startTimerAction): stop their timer elsewhere.
  await args.supabase
    .from('repair_time_logs')
    .update({ stopped_at: new Date().toISOString() })
    .eq('tenant_id', args.tenantId)
    .eq('technician_id', args.techUserId)
    .neq('ticket_id', args.ticketId)
    .is('stopped_at', null)
  await args.supabase.from('repair_time_logs').insert({
    ticket_id: args.ticketId,
    tenant_id: args.tenantId,
    technician_id: args.techUserId,
    started_at: new Date().toISOString(),
    notes: `auto: ${args.reason}`,
  })
}

async function stopRunningTimers(args: {
  supabase: AdminLikeClient
  tenantId: string
  ticketId: string
  reason: 'needs_parts' | 'qa' | 'ready' | 'voided' | 'abandoned'
}): Promise<void> {
  await args.supabase
    .from('repair_time_logs')
    .update({ stopped_at: new Date().toISOString() })
    .eq('ticket_id', args.ticketId)
    .eq('tenant_id', args.tenantId)
    .is('stopped_at', null)
}

// ── Update basic fields (title / promised / description / notes) ─────────────

// ── Set quote ───────────────────────────────────────────────────────────────

export async function setQuoteAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairQuoteSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    quote_amount: formData.get('quote_amount'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  if (ticket.is_locked) return { error: 'customer_locked' }

  const res = await applyRepairQuote({
    supabase,
    tenantId,
    userId,
    ticket,
    amount: v.quote_amount,
    notes: v.notes ?? null,
  })
  if ('error' in res) return res

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

// ── Request approval ───────────────────────────────────────────────────────

export async function requestApprovalAction(
  ticketId: string,
): Promise<ActionResult> {
  if (!ticketId) return { error: 'missing_ticket_id' }
  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    ticketId,
  )
  if (ticket.status !== 'quoted') return { error: 'illegalTransition' }

  const { error } = await supabase
    .from('repair_tickets')
    .update({ status: 'awaiting_approval', updated_by: userId })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'note',
    new_status: 'awaiting_approval',
    notes: 'Approval requested',
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { kind: 'request_approval', new_status: 'awaiting_approval' },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

// ── Approve quote ───────────────────────────────────────────────────────────

export async function approveQuoteAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairApproveQuoteSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  const res = await approveRepairQuote({
    supabase,
    tenantId,
    userId,
    ticket,
    atDropoff: false,
    notes: v.notes ?? null,
  })
  if ('error' in res) return { error: res.error }

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair/my-jobs')
  revalidatePath('/repair')
  return { ok: true }
}

// ── Collect deposit ─────────────────────────────────────────────────────────

export async function collectDepositAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairCollectDepositSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    deposit_amount: formData.get('deposit_amount'),
    payment_method: formData.get('payment_method') ?? 'cash',
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  if (ticket.is_locked) return { error: 'customer_locked' }

  // The amount typed is the deposit the ticket should show. The money that
  // moved NOW is only the difference from the deposit already on it: the
  // drawer adds up every event amount (`loadDrawerCash`), so booking the
  // full amount again would count the first deposit twice. A correction
  // downward is a negative amount — money handed back.
  const prevDeposit = Number(ticket.deposit_amount ?? 0)
  const moved = r4(v.deposit_amount - prevDeposit)

  // What the ticket shows now, to put back if the event cannot be written.
  const { data: before, error: beforeErr } = await supabase
    .from('repair_tickets')
    .select('deposit_collected_at, balance_due')
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (beforeErr || !before) return { error: beforeErr?.message ?? 'not_found' }

  const balance = computeBalanceDue({
    quote: ticket.quote_amount,
    deposit: v.deposit_amount,
  })

  // Only from the deposit just read: a second press of the button (or
  // another clerk) finds it changed and books nothing.
  const { data: saved, error } = await supabase
    .from('repair_tickets')
    .update({
      deposit_amount: v.deposit_amount,
      deposit_collected_at: new Date().toISOString(),
      balance_due: balance,
      updated_by: userId,
    })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
    .eq('deposit_amount', prevDeposit)
    .select('id')
  if (error) return { error: error.message }
  if ((saved ?? []).length === 0) return { error: 'illegalTransition' }

  if (moved !== 0) {
    const { error: eventErr } = await supabase.from('repair_ticket_events').insert({
      ticket_id: ticket.id,
      tenant_id: tenantId,
      event_type: 'note',
      amount: moved,
      // Money taken: the drawer close reads it by this (patches/0113).
      payment_method: v.payment_method,
      notes:
        (prevDeposit === 0
          ? `Deposit collected (${v.payment_method})`
          : `Deposit changed ${prevDeposit} → ${v.deposit_amount} (${v.payment_method})`) +
        (v.notes ? ` — ${v.notes}` : ''),
      performed_by: userId,
    })
    if (eventErr) {
      // Without the event the drawer never hears of this money: the
      // deposit goes back to what it was and the clerk is told.
      console.error('[repair.deposit] event insert failed', eventErr.message)
      const { error: backErr } = await supabase
        .from('repair_tickets')
        .update({
          deposit_amount: prevDeposit,
          deposit_collected_at: before.deposit_collected_at,
          balance_due: before.balance_due,
          updated_by: userId,
        })
        .eq('id', ticket.id)
        .eq('tenant_id', tenantId)
      if (backErr) {
        console.error('[repair.deposit] deposit not put back', ticket.id, backErr.message)
      }
      return { error: eventErr.message }
    }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'collect_deposit',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: {
      deposit_amount: v.deposit_amount,
      previous_deposit_amount: prevDeposit,
      payment_method: v.payment_method,
    },
  })

  revalidatePath(`/repair/${ticket.id}`)
  return { ok: true }
}

// ── Start work ──────────────────────────────────────────────────────────────

export async function startWorkAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairStartWorkSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    assigned_to: formData.get('assigned_to'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  const cur = ticket.status as RepairStatus
  if (cur !== 'awaiting_approval' && cur !== 'in_progress' && cur !== 'needs_parts') {
    return { error: 'illegalTransition' }
  }

  const patch: RepairTicketUpdate = {
    status: 'in_progress',
    updated_by: userId,
  }
  if (v.assigned_to !== undefined) patch.assigned_to = v.assigned_to

  const { error } = await supabase
    .from('repair_tickets')
    .update(patch)
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'started',
    new_status: 'in_progress',
    notes: v.notes,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'start_work',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { new_status: 'in_progress', assigned_to: v.assigned_to ?? null },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

// ── Mark needs parts ────────────────────────────────────────────────────────

export async function markNeedsPartsAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairNeedsPartsSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  const fromStatus = ticket.status as RepairStatus
  if (!canTransition(fromStatus, 'needs_parts'))
    return { error: 'illegalTransition' }

  const { error } = await supabase
    .from('repair_tickets')
    .update({ status: 'needs_parts', updated_by: userId })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  // Auto-stop running timers when leaving in_progress.
  if (shouldStopTimerOnLeave(fromStatus)) {
    await stopRunningTimers({
      supabase,
      tenantId,
      ticketId: ticket.id,
      reason: 'needs_parts',
    })
  }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'parts_needed',
    new_status: 'needs_parts',
    notes: v.notes,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'mark_needs_parts',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { new_status: 'needs_parts', notes: v.notes ?? null },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

// ── Parts received ─────────────────────────────────────────────────────────

export async function partsReceivedAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairPartsReceivedSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  if (ticket.status !== 'needs_parts') return { error: 'illegalTransition' }

  const { error } = await supabase
    .from('repair_tickets')
    .update({ status: 'in_progress', updated_by: userId })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  // Auto-open timer for the assigned tech when entering in_progress.
  // (No-op if no tech is assigned — operator can still hit Resume manually.)
  if (ticket.assigned_to && shouldOpenTimerOnEnter('in_progress')) {
    await openTimerForTech({
      supabase,
      tenantId,
      ticketId: ticket.id,
      techUserId: ticket.assigned_to,
      reason: 'parts_received',
    })
  }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'parts_received',
    new_status: 'in_progress',
    notes: v.notes,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'parts_received',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { new_status: 'in_progress' },
  })

  revalidatePath(`/repair/${ticket.id}`)
  return { ok: true }
}

// ── Mark complete ──────────────────────────────────────────────────────────

export async function markCompleteAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairCompleteSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  const cur = ticket.status as RepairStatus
  if (cur !== 'in_progress' && cur !== 'needs_parts')
    return { error: 'illegalTransition' }

  const { error } = await supabase
    .from('repair_tickets')
    .update({
      status: 'ready',
      completed_at: new Date().toISOString(),
      updated_by: userId,
    })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  // Auto-stop any running timer (in_progress always has one open if a
  // tech claimed; needs_parts won't but the call is a no-op).
  if (shouldStopTimerOnLeave(cur)) {
    await stopRunningTimers({
      supabase,
      tenantId,
      ticketId: ticket.id,
      reason: 'ready',
    })
  }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'completed',
    new_status: 'ready',
    notes: v.notes,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'mark_complete',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { new_status: 'ready' },
  })

  // Optional "text the customer when ready" (settings.repair_ready_auto_notify).
  await notifyRepairReadyIfEnabled({ tenantId, ticketId: ticket.id })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

// ── Record pickup ──────────────────────────────────────────────────────────

export async function recordPickupAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairPickupSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    pickup_by_name: formData.get('pickup_by_name'),
    pickup_id_check: formData.get('pickup_id_check'),
    payment_method: formData.get('payment_method') ?? 'cash',
    paid_amount: formData.get('paid_amount'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  if (ticket.status !== 'ready') return { error: 'illegalTransition' }

  // The tenders (patches/0196): one or several — cash, card, check, the
  // shop's payment types (Zelle…). They must cover exactly the amount paid
  // (cash beyond it is change). Checked BEFORE anything is written.
  let tenderLines: RpcTenderLine[] | null = null
  const tendersRaw = formData.get('tenders')
  if (typeof tendersRaw === 'string' && tendersRaw.trim() !== '' && Number(v.paid_amount ?? 0) > 0) {
    const planned = planTenders(tendersRaw, Number(v.paid_amount), { cardSlip: false })
    if (!planned.ok) return { error: planned.error }
    if (planned.plan.remaining > 0) return { error: 'balanceRemaining' }
    tenderLines = planned.plan.lines
    const typeIds = [...new Set(tenderLines.map((l) => l.type_id).filter((x): x is string => !!x))]
    if (typeIds.length > 0) {
      const types = await loadPaymentTypes(tenantId, { activeOnly: true })
      const ok = typeIds.every((id) => {
        const ty = types.find((x) => x.id === id)
        return !!ty && tenderLines!.filter((l) => l.type_id === id).every((l) => l.method === ty.base)
      })
      if (!ok) return { error: 'paymentTypeUnavailable' }
    }
  }

  // Optional signature upload to repair-photos bucket under pickup folder.
  let signaturePath: string | null = null
  const sigFile = formData.get('signature_file')
  if (sigFile instanceof File && sigFile.size > 0) {
    if (sigFile.size > MAX_REPAIR_SIGNATURE_BYTES)
      return { error: 'tooLarge' }
    const sigMime = resolveUploadMime(sigFile)
    if (!ALLOWED_REPAIR_SIGNATURE_MIME_TYPES.includes(sigMime as never))
      return { error: 'mimeNotAllowed' }
    const sigUp = await prepareUpload(sigFile, sigMime)
    const ext = pickExt(sigUp.mime, sigUp.filename)
    const path = `${tenantId}/${ticket.id}/pickup/signature_${newUuid()}.${ext}`
    try {
      await uploadToBucket({
        bucket: REPAIR_PHOTOS_BUCKET,
        path,
        body: sigUp.body,
        contentType: sigUp.mime,
      })
      signaturePath = path
    } catch (err) {
      console.error('[repair.pickup] signature upload failed', err)
    }
  }

  const newPaid = r4(
    Number(ticket.paid_amount ?? 0) + Number(v.paid_amount ?? 0),
  )

  // Re-derive balance due so any payment further reduces it.
  const balance = computeBalanceDue({
    quote: ticket.quote_amount,
    deposit: ticket.deposit_amount,
    paymentsApplied: newPaid,
  })

  const { data: pickedUp, error } = await supabase
    .from('repair_tickets')
    .update({
      status: 'picked_up',
      picked_up_at: new Date().toISOString(),
      pickup_by_name: v.pickup_by_name,
      pickup_id_check: v.pickup_id_check,
      pickup_signature_path: signaturePath,
      paid_amount: newPaid,
      balance_due: balance,
      is_locked: true,
      updated_by: userId,
    })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
    // Only a ticket still waiting for pickup: a second press of the button
    // changes no row and must not write a second payment.
    .eq('status', 'ready')
    .select('id')
  if (error) return { error: error.message }
  if ((pickedUp ?? []).length === 0) return { error: 'illegalTransition' }

  // One tender rides on the pickup event (as before); several each get their
  // own payment event and the pickup event carries no money — the drawer
  // close adds every event with a payment_method (rule 24).
  const one = tenderLines && tenderLines.length === 1 ? tenderLines[0] : null
  const several = tenderLines && tenderLines.length > 1 ? tenderLines : null
  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'pickup',
    new_status: 'picked_up',
    amount: several ? null : v.paid_amount,
    // Money taken at pickup, if any: the drawer close reads it by this.
    payment_method: several ? null : v.paid_amount ? (one?.method ?? v.payment_method) : null,
    payment_type_id: one?.type_id ?? null,
    payment_reference: one?.reference ?? null,
    notes: `${v.pickup_by_name}${v.notes ? ` — ${v.notes}` : ''}`,
    performed_by: userId,
  })
  if (several) {
    const { error: payErr } = await supabase.from('repair_ticket_events').insert(
      several.map((l) => ({
        ticket_id: ticket.id,
        tenant_id: tenantId,
        event_type: 'note' as const,
        amount: l.amount,
        payment_method: l.method,
        payment_type_id: l.type_id,
        payment_reference: l.reference,
        notes: 'Paid at pickup',
        performed_by: userId,
      })),
    )
    if (payErr) console.error('[repair.pickup] split payment events failed', ticket.id, payErr.message)
  }

  await logAudit({
    tenantId,
    userId,
    action: 'record_pickup',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: {
      pickup_by_name: v.pickup_by_name,
      payment_method: v.payment_method,
      paid_amount: v.paid_amount,
      ...(tenderLines ? { tenders: tenderLines.map((l) => ({ method: l.method, amount: l.amount, type_id: l.type_id, reference: l.reference })) } : {}),
      signature_uploaded: !!signaturePath,
      new_status: 'picked_up',
    },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

// ── Mark abandoned (+ convert to inventory) ───────────────────────────────

export async function markAbandonedAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairAbandonSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    abandon_reason: formData.get('abandon_reason'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  const fromStatus = ticket.status as RepairStatus
  if (!canTransition(fromStatus, 'abandoned'))
    return { error: 'illegalTransition' }

  // Abandonment period: GREATEST(settings.abandoned_repair_days, statute),
  // counted from the promised pickup date (falling back to completion,
  // then intake) in the shop's calendar.
  const rules = await loadTenantRules(supabase, tenantId)
  const { data: dates } = await supabase
    .from('repair_tickets')
    .select('promised_date, completed_at, created_at')
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const anchor =
    dates?.promised_date ??
    dates?.completed_at?.slice(0, 10) ??
    dates?.created_at?.slice(0, 10) ??
    null
  if (anchor && rules.repairAbandonDays > 0) {
    const eligibleOn = addDaysIso(anchor, rules.repairAbandonDays)
    if (todayInTimezone(rules.timezone) < eligibleOn) {
      return { error: `repair_abandon_not_eligible_until:${eligibleOn}` }
    }
  }

  if (shouldStopTimerOnLeave(fromStatus)) {
    await stopRunningTimers({
      supabase,
      tenantId,
      ticketId: ticket.id,
      reason: 'abandoned',
    })
  }

  // 1. Flip to abandoned + lock — only from the status just read, so a
  //    second press of the button cannot put the piece in stock twice.
  const { data: flipped, error: upErr } = await supabase
    .from('repair_tickets')
    .update({
      status: 'abandoned',
      is_locked: true,
      updated_by: userId,
    })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
    .eq('status', fromStatus)
    .select('id')
  if (upErr) return { error: upErr.message }
  if ((flipped ?? []).length === 0) return { error: 'illegalTransition' }

  // 2. Convert to inventory. Item description carried from the ticket; the
  //    enum value 'abandoned_repair' already exists in inventory_source as of
  //    patches/0003. SKU auto-assigns via the inventory trigger.
  const { data: invRow, error: invErr } = await supabase
    .from('inventory_items')
    .insert({
      tenant_id: tenantId,
      sku: '',
      sku_number: 0,
      description: ticket.item_description,
      category: 'other',
      cost_basis: 0,
      source: 'abandoned_repair',
      // The shop's today, not the UTC date (rule 18).
      acquired_at: todayInTimezone(rules.timezone),
      acquired_cost: 0,
      location: 'safe',
      status: 'available',
      notes: `Abandoned from repair ticket ${ticket.ticket_number ?? ticket.id}`,
      created_by: userId,
      updated_by: userId,
    })
    .select('id')
    .single()

  if (invErr || !invRow) {
    // An abandoned ticket with no piece in stock is a piece that exists
    // nowhere. The ticket goes back to what it was and the clerk is told.
    console.error(
      '[repair.abandon] inventory insert failed',
      invErr?.message,
    )
    const { error: backErr } = await supabase
      .from('repair_tickets')
      .update({
        status: fromStatus,
        is_locked: ticket.is_locked,
        updated_by: userId,
      })
      .eq('id', ticket.id)
      .eq('tenant_id', tenantId)
      .eq('status', 'abandoned')
    if (backErr) {
      console.error('[repair.abandon] ticket not put back', ticket.id, backErr.message)
    }
    revalidatePath(`/repair/${ticket.id}`)
    return { error: invErr?.message ?? 'inventory_insert_failed' }
  }

  // 3. Event.
  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'abandoned_conversion',
    new_status: 'abandoned',
    notes: v.abandon_reason,
    performed_by: userId,
  })

  // Back-link the new inventory id to the source ticket.
  await supabase
    .from('repair_tickets')
    .update({ source_inventory_item_id: invRow.id })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)

  await logAudit({
    tenantId,
    userId,
    action: 'create',
    tableName: 'inventory_items',
    recordId: invRow.id,
    changes: {
      source: 'abandoned_repair',
      from_repair_ticket_id: ticket.id,
      description: ticket.item_description,
    },
  })

  await logAudit({
    tenantId,
    userId,
    action: 'mark_abandoned',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: {
      reason: v.abandon_reason,
      created_inventory_id: invRow.id,
      new_status: 'abandoned',
    },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  revalidatePath('/inventory')
  return { ok: true }
}

// ── Void ────────────────────────────────────────────────────────────────────

export async function voidTicketAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairVoidSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    reason: formData.get('reason'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  const fromStatus = ticket.status as RepairStatus
  if (!canTransition(fromStatus, 'voided'))
    return { error: 'illegalTransition' }
  if (shouldStopTimerOnLeave(fromStatus)) {
    await stopRunningTimers({
      supabase,
      tenantId,
      ticketId: ticket.id,
      reason: 'voided',
    })
  }

  // The void's trigger (patches/0131) puts these back in stock; the audit
  // row names them.
  const { data: stockParts } = await supabase
    .from('repair_ticket_items')
    .select('id, inventory_item_id, description')
    .eq('ticket_id', ticket.id)
    .eq('tenant_id', tenantId)
    .not('inventory_item_id', 'is', null)
    .is('deleted_at', null)

  const { error } = await supabase
    .from('repair_tickets')
    .update({
      status: 'voided',
      is_locked: true,
      updated_by: userId,
    })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'void',
    new_status: 'voided',
    notes: v.reason,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'void',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: {
      reason: v.reason,
      new_status: 'voided',
      parts_returned_to_stock: (stockParts ?? []).map((p) => ({
        part_id: p.id,
        inventory_item_id: p.inventory_item_id,
        description: p.description,
      })),
    },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

// ── Assign technician ──────────────────────────────────────────────────────

export async function assignTechnicianAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairAssignSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    assigned_to: formData.get('assigned_to'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  // Routing a ticket is a manager-level decision (it changes who is
  // accountable for the work). Tech members can self-assign by claiming
  // an unassigned ticket, but they shouldn't be moving tickets between
  // jewelers from this surface.
  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
    'repair.manage',
  )
  const cur = ticket.status as RepairStatus

  // Decide the new status.
  // - awaiting_approval → assigned (the standard route-after-quote path)
  // - assigned          → assigned (re-routing to a different tech)
  // - in_progress / needs_parts / tech_qa → keep status (mid-work
  //   re-assignment; rare but legal)
  // - intake / quoted / terminal → refuse
  let nextStatus: RepairStatus = cur
  let isFirstAssign = false
  if (cur === 'awaiting_approval') {
    nextStatus = 'assigned'
    isFirstAssign = true
  } else if (cur === 'assigned') {
    nextStatus = 'assigned'
  } else if (
    cur === 'in_progress' ||
    cur === 'needs_parts' ||
    cur === 'tech_qa'
  ) {
    nextStatus = cur
  } else {
    return { error: 'illegalTransition' }
  }

  const patch: RepairTicketUpdate = {
    assigned_to: v.assigned_to,
    updated_by: userId,
  }
  if (nextStatus !== cur) patch.status = nextStatus
  // Stamp assigned_at on the FIRST routing only — re-assignment keeps
  // the original timestamp so we can measure how long the queue took.
  if (isFirstAssign || ticket.assigned_at == null) {
    patch.assigned_at = new Date().toISOString()
  }

  const { error } = await supabase
    .from('repair_tickets')
    .update(patch)
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'assigned_to_tech',
    new_status: nextStatus !== cur ? nextStatus : null,
    notes: null,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'assign_technician',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: {
      assigned_to: v.assigned_to ?? null,
      new_status: nextStatus !== cur ? nextStatus : null,
    },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

// ── Tech actions: claim / send-to-QA / approve-QA / return-from-QA ────────

/**
 * Claim an `assigned` ticket and start work. Auto-opens a time log so
 * the jeweler doesn't have to remember a separate punch-in step. The
 * assigned tech (or a manager override) is the only one who can claim.
 */
export async function claimTicketAction(
  formData: FormData,
): Promise<ActionResult> {
  const ticketIdRaw = formData.get('ticket_id')
  if (typeof ticketIdRaw !== 'string' || !ticketIdRaw)
    return { error: 'validation_failed' }

  const { ticket, supabase, userId, tenantId, permissions } = await resolveTicketScope(
    ticketIdRaw,
    'repair.bench',
  )

  if (ticket.status !== 'assigned') return { error: 'illegalTransition' }
  if (!(await itemsReceived(supabase, tenantId, ticket.id))) return { error: 'receipt_required' }

  // Authorization: must be the assigned tech, or a manager-level role.
  // Manager override lets owners reassign-and-claim in one step if a
  // jeweler is out and the ticket needs to move.
  // The permissions the guard resolved — a chain_admin working in a branch
  // has no membership row of their own there, so re-reading would refuse them.
  const isManager = permissions.has('repair.manage')
  if (!isManager && ticket.assigned_to !== userId) {
    return { error: 'notAuthorized' }
  }

  // If a manager is claiming for someone else, also re-route assigned_to
  // to the claiming user so the timer + audit trail line up.
  const claimingTechId = isManager && ticket.assigned_to == null
    ? userId
    : (ticket.assigned_to ?? userId)

  const patch: RepairTicketUpdate = {
    status: 'in_progress',
    claimed_at: new Date().toISOString(),
    updated_by: userId,
  }
  if (ticket.assigned_to == null) patch.assigned_to = claimingTechId

  const { error } = await supabase
    .from('repair_tickets')
    .update(patch)
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await openTimerForTech({
    supabase,
    tenantId,
    ticketId: ticket.id,
    techUserId: claimingTechId,
    reason: 'claim',
  })

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'claimed_by_tech',
    new_status: 'in_progress',
    notes: null,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'claim_ticket',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { new_status: 'in_progress', claimed_by: claimingTechId },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

/**
 * Tech finished hands-on work — move to tech_qa and stop the timer.
 * Final QA pass before marking the ticket ready for customer pickup.
 */
export async function sendToQaAction(
  formData: FormData,
): Promise<ActionResult> {
  const ticketIdRaw = formData.get('ticket_id')
  const notes = formData.get('notes')
  if (typeof ticketIdRaw !== 'string' || !ticketIdRaw)
    return { error: 'validation_failed' }

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    ticketIdRaw,
    'repair.bench',
  )

  if (!canTransition(ticket.status as RepairStatus, 'tech_qa'))
    return { error: 'illegalTransition' }

  const { error } = await supabase
    .from('repair_tickets')
    .update({ status: 'tech_qa', updated_by: userId })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  if (shouldStopTimerOnLeave('in_progress')) {
    await stopRunningTimers({
      supabase,
      tenantId,
      ticketId: ticket.id,
      reason: 'qa',
    })
  }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'qa_started',
    new_status: 'tech_qa',
    notes: typeof notes === 'string' && notes.trim() ? notes.trim() : null,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'send_to_qa',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { new_status: 'tech_qa' },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

/**
 * QA passes — mark ready for customer pickup. Same end state as
 * markCompleteAction, but the source is the tech_qa stage so the audit
 * trail records 'qa_completed' instead of 'completed'.
 */
export async function approveQaAction(
  formData: FormData,
): Promise<ActionResult> {
  const ticketIdRaw = formData.get('ticket_id')
  const notes = formData.get('notes')
  if (typeof ticketIdRaw !== 'string' || !ticketIdRaw)
    return { error: 'validation_failed' }

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    ticketIdRaw,
    'repair.bench',
  )

  if (ticket.status !== 'tech_qa') return { error: 'illegalTransition' }

  const { error } = await supabase
    .from('repair_tickets')
    .update({
      status: 'ready',
      completed_at: new Date().toISOString(),
      updated_by: userId,
    })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'qa_completed',
    new_status: 'ready',
    notes: typeof notes === 'string' && notes.trim() ? notes.trim() : null,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'approve_qa',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { new_status: 'ready' },
  })

  // Optional "text the customer when ready" (settings.repair_ready_auto_notify).
  await notifyRepairReadyIfEnabled({ tenantId, ticketId: ticket.id })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

/**
 * QA failed — send back to in_progress for more work. Reopens the
 * timer for the assigned tech.
 */
export async function returnFromQaAction(
  formData: FormData,
): Promise<ActionResult> {
  const ticketIdRaw = formData.get('ticket_id')
  const notes = formData.get('notes')
  if (typeof ticketIdRaw !== 'string' || !ticketIdRaw)
    return { error: 'validation_failed' }

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    ticketIdRaw,
    'repair.bench',
  )

  if (ticket.status !== 'tech_qa') return { error: 'illegalTransition' }
  if (!canTransition('tech_qa', 'in_progress'))
    return { error: 'illegalTransition' }

  const { error } = await supabase
    .from('repair_tickets')
    .update({ status: 'in_progress', updated_by: userId })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  if (ticket.assigned_to && shouldOpenTimerOnEnter('in_progress')) {
    await openTimerForTech({
      supabase,
      tenantId,
      ticketId: ticket.id,
      techUserId: ticket.assigned_to,
      reason: 'qa_returned',
    })
  }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'qa_returned',
    new_status: 'in_progress',
    notes: typeof notes === 'string' && notes.trim() ? notes.trim() : null,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'return_from_qa',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { new_status: 'in_progress' },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true }
}

// ── Add note ───────────────────────────────────────────────────────────────

export async function addNoteAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairAddNoteSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'note',
    notes: v.notes,
    performed_by: userId,
  })
  await logAudit({
    tenantId,
    userId,
    action: 'add_note',
    tableName: 'repair_ticket_events',
    recordId: ticket.id,
    changes: { notes: v.notes },
  })
  revalidatePath(`/repair/${ticket.id}`)
  return { ok: true }
}

// ── Stones ──────────────────────────────────────────────────────────────────

export async function addStoneAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairAddStoneSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    stone_index: formData.get('stone_index'),
    stone_type: formData.get('stone_type'),
    shape: formData.get('shape'),
    size_mm: formData.get('size_mm'),
    weight_carats: formData.get('weight_carats'),
    color: formData.get('color'),
    clarity: formData.get('clarity'),
    mounting_type: formData.get('mounting_type'),
    mounting_position: formData.get('mounting_position'),
    source: formData.get('source'),
    shop_inventory_item_id: formData.get('shop_inventory_item_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )
  if (ticket.is_locked) return { error: 'customer_locked' }

  const { data: inserted, error } = await supabase
    .from('repair_ticket_stones')
    .insert({
      ticket_id: ticket.id,
      tenant_id: tenantId,
      stone_index: v.stone_index,
      stone_type: v.stone_type,
      shape: v.shape,
      size_mm: v.size_mm,
      weight_carats: v.weight_carats,
      color: v.color,
      clarity: v.clarity,
      mounting_type: v.mounting_type,
      mounting_position: v.mounting_position,
      source: v.source,
      shop_inventory_item_id: v.shop_inventory_item_id,
      notes: v.notes,
    })
    .select('id')
    .single()
  if (error) return { error: error.message }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'note',
    notes: `Stone added (${v.stone_type})`,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'add_stone_repair',
    tableName: 'repair_ticket_stones',
    recordId: inserted?.id ?? ticket.id,
    changes: {
      stone_index: v.stone_index,
      stone_type: v.stone_type,
      source: v.source,
    },
  })

  revalidatePath(`/repair/${ticket.id}`)
  return { ok: true }
}

export async function removeStoneAction(
  stoneId: string,
): Promise<ActionResult> {
  if (!stoneId) return { error: 'missing_stone_id' }
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: stone } = await ctx.supabase
    .from('repair_ticket_stones')
    .select('id, tenant_id, ticket_id')
    .eq('id', stoneId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!stone) return { error: 'not_found' }
  const { supabase, userId } = await requirePermission(
    stone.tenant_id,
    'repair.tickets',
  )

  // A locked ticket (picked up / abandoned / voided) keeps its stones, as
  // addStoneAction refuses to add one.
  const { data: parent } = await supabase
    .from('repair_tickets')
    .select('is_locked')
    .eq('id', stone.ticket_id)
    .eq('tenant_id', stone.tenant_id)
    .maybeSingle()
  if (!parent) return { error: 'not_found' }
  if (parent.is_locked) return { error: 'customer_locked' }

  const { error } = await supabase
    .from('repair_ticket_stones')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', stoneId)
    .eq('tenant_id', stone.tenant_id)
  if (error) return { error: error.message }

  await logAudit({
    tenantId: stone.tenant_id,
    userId,
    action: 'remove_stone_repair',
    tableName: 'repair_ticket_stones',
    recordId: stoneId,
    changes: { ticket_id: stone.ticket_id },
  })

  revalidatePath(`/repair/${stone.ticket_id}`)
  return { ok: true }
}

// ── Parts ──────────────────────────────────────────────────────────────────

export async function addPartAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairAddPartSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    inventory_item_id: formData.get('inventory_item_id'),
    description: formData.get('description'),
    quantity: formData.get('quantity'),
    unit_cost: formData.get('unit_cost'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  // A closed ticket (locked at pickup) takes a part only from owner /
  // manager, with a reason — the same rule as removing one.
  const why = String(formData.get('reason') ?? '').trim().slice(0, 500)
  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(v.ticket_id)
  if (ticket.is_locked) {
    if (why.length < 3) return { error: 'reason_required' }
    await requirePermission(tenantId, 'repair.closed_parts')
  }

  const total = lineTotalCost({ quantity: v.quantity, unit_cost: v.unit_cost })

  const { data: inserted, error } = await supabase
    .from('repair_ticket_items')
    .insert({
      ticket_id: ticket.id,
      tenant_id: tenantId,
      inventory_item_id: v.inventory_item_id,
      description: v.description,
      quantity: v.quantity,
      unit_cost: v.unit_cost,
      total_cost: total,
      notes: v.notes,
    })
    .select('id')
    .single()
  if (error) {
    // The item went out of stock (sold, used on another ticket) between
    // opening the popup and saving: patches/0130's trigger refuses it.
    if (error.message.includes('inventory_item_not_available')) {
      return { error: 'inventory_item_not_available' }
    }
    return { error: error.message }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'add_part',
    tableName: 'repair_ticket_items',
    recordId: inserted?.id ?? ticket.id,
    changes: {
      ticket_id: ticket.id,
      description: v.description,
      quantity: v.quantity,
      unit_cost: v.unit_cost,
      total_cost: total,
      inventory_item_id: v.inventory_item_id ?? null,
      ticket_closed: ticket.is_locked,
      reason: why || null,
    },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

/**
 * Soft-deletes a part. On an open ticket any repair staff may; on a closed
 * one (locked at pickup) only owner / manager, and only with a reason — the
 * part is a cost of the job, not the customer's money, so the ticket's
 * charges never change, but the correction is in the audit log.
 */
export async function removePartAction(
  partId: string,
  reason?: string,
): Promise<ActionResult> {
  if (!partId) return { error: 'missing_part_id' }
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: part } = await ctx.supabase
    .from('repair_ticket_items')
    .select('id, tenant_id, ticket_id, description, total_cost, inventory_item_id, ticket:repair_tickets(is_locked)')
    .eq('id', partId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!part) return { error: 'not_found' }
  const closed = part.ticket?.is_locked === true
  const why = (reason ?? '').trim().slice(0, 500)
  if (closed && why.length < 3) return { error: 'reason_required' }
  const { supabase, userId } = await requirePermission(
    part.tenant_id,
    closed ? 'repair.closed_parts' : 'repair.tickets',
  )

  const { error } = await supabase
    .from('repair_ticket_items')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', partId)
    .eq('tenant_id', part.tenant_id)
  if (error) return { error: error.message }

  await logAudit({
    tenantId: part.tenant_id,
    userId,
    action: 'remove_part',
    tableName: 'repair_ticket_items',
    recordId: partId,
    changes: {
      ticket_id: part.ticket_id,
      description: part.description,
      total_cost: part.total_cost,
      inventory_item_id: part.inventory_item_id,
      ticket_closed: closed,
      reason: why || null,
    },
  })

  revalidatePath(`/repair/${part.ticket_id}`)
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

// ── Photos ──────────────────────────────────────────────────────────────────

export async function addPhotoAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairAddPhotoSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    kind: formData.get('kind'),
    caption: formData.get('caption'),
    position: formData.get('position'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
  )

  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0)
    return { error: 'missing_file' }
  if (file.size > MAX_REPAIR_PHOTO_BYTES) return { error: 'tooLarge' }
  const mime = resolveUploadMime(file)
  if (!ALLOWED_REPAIR_PHOTO_MIME_TYPES.includes(mime as never))
    return { error: 'mimeNotAllowed' }

  const up = await prepareUpload(file, mime)
  const ext = pickExt(up.mime, up.filename)
  const path = `${tenantId}/${ticket.id}/${v.kind}/${newUuid()}.${ext}`
  try {
    await uploadToBucket({
      bucket: REPAIR_PHOTOS_BUCKET,
      path,
      body: up.body,
      contentType: up.mime,
    })
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'uploadFailed',
    }
  }

  const { data: inserted, error } = await supabase
    .from('repair_ticket_photos')
    .insert({
      ticket_id: ticket.id,
      tenant_id: tenantId,
      storage_path: path,
      kind: v.kind,
      caption: v.caption,
      position: v.position,
      uploaded_by: userId,
    })
    .select('id')
    .single()
  if (error) return { error: error.message }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'photo_added',
    notes: `${v.kind} photo`,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'photo_upload_repair',
    tableName: 'repair_ticket_photos',
    recordId: inserted?.id ?? ticket.id,
    changes: { kind: v.kind },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

export async function removePhotoAction(
  photoId: string,
): Promise<ActionResult> {
  if (!photoId) return { error: 'missing_photo_id' }
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: photo } = await ctx.supabase
    .from('repair_ticket_photos')
    .select('id, tenant_id, ticket_id, storage_path')
    .eq('id', photoId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!photo) return { error: 'not_found' }
  const { ticket, supabase, userId } = await resolveTicketScope(photo.ticket_id)
  if (ticket.is_locked) return { error: 'customer_locked' }

  const { error } = await supabase
    .from('repair_ticket_photos')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', photoId)
    .eq('tenant_id', photo.tenant_id)
  if (error) return { error: error.message }

  await deleteRepairPhotoFileIfUnused(supabase, photo.tenant_id, photo.storage_path)

  await logAudit({
    tenantId: photo.tenant_id,
    userId,
    action: 'photo_delete_repair',
    tableName: 'repair_ticket_photos',
    recordId: photoId,
    changes: { ticket_id: photo.ticket_id },
  })

  revalidatePath(`/repair/${photo.ticket_id}`)
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

/**
 * Puts a new photo in the place of an old one: same kind (intake / in
 * progress / final / reference), position and caption. The old row is
 * soft-deleted.
 */
export async function replacePhotoAction(
  formData: FormData,
): Promise<ActionResult> {
  const photoId = (formData.get('photo_id') as string | null)?.trim()
  if (!photoId) return { error: 'missing_photo_id' }
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: old } = await ctx.supabase
    .from('repair_ticket_photos')
    .select('id, ticket_id, storage_path, kind, caption, position')
    .eq('id', photoId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!old) return { error: 'not_found' }
  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(old.ticket_id)
  if (ticket.is_locked) return { error: 'customer_locked' }

  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return { error: 'missing_file' }
  if (file.size > MAX_REPAIR_PHOTO_BYTES) return { error: 'tooLarge' }
  const mime = resolveUploadMime(file)
  if (!ALLOWED_REPAIR_PHOTO_MIME_TYPES.includes(mime as never))
    return { error: 'mimeNotAllowed' }

  const up = await prepareUpload(file, mime)
  const ext = pickExt(up.mime, up.filename)
  const path = `${tenantId}/${ticket.id}/${old.kind}/${newUuid()}.${ext}`
  try {
    await uploadToBucket({
      bucket: REPAIR_PHOTOS_BUCKET,
      path,
      body: up.body,
      contentType: up.mime,
    })
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'uploadFailed' }
  }

  const { data: inserted, error } = await supabase
    .from('repair_ticket_photos')
    .insert({
      ticket_id: ticket.id,
      tenant_id: tenantId,
      storage_path: path,
      kind: old.kind,
      caption: old.caption,
      position: old.position,
      uploaded_by: userId,
    })
    .select('id')
    .single()
  if (error || !inserted) {
    await deleteFromBucket({ bucket: REPAIR_PHOTOS_BUCKET, path }).catch(() => {})
    return { error: error?.message ?? 'insert_failed' }
  }

  await supabase
    .from('repair_ticket_photos')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', photoId)
    .eq('tenant_id', tenantId)

  await deleteRepairPhotoFileIfUnused(supabase, tenantId, old.storage_path)

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'photo_added',
    notes: `${old.kind} photo replaced`,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'photo_replace_repair',
    tableName: 'repair_ticket_photos',
    recordId: inserted.id,
    changes: { kind: old.kind, replaces_photo_id: photoId },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

/**
 * Removes a repair photo's file only when nothing else still shows it. A
 * ticket made from a custom quote shares the quote's reference photo file
 * (custom_quotes.reference_photo_path), so deleting it would break the
 * photo on the quote.
 */
async function deleteRepairPhotoFileIfUnused(
  supabase: AdminLikeClient,
  tenantId: string,
  path: string,
): Promise<void> {
  const [photos, quotes] = await Promise.all([
    supabase
      .from('repair_ticket_photos')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('storage_path', path)
      .is('deleted_at', null),
    supabase
      .from('custom_quotes')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('reference_photo_path', path),
  ])
  // A failed check keeps the file: an orphan file is harmless, a missing
  // one is a broken photo.
  if ([photos, quotes].some((r) => r.error || (r.count ?? 0) > 0)) return
  await deleteFromBucket({ bucket: REPAIR_PHOTOS_BUCKET, path }).catch(() => {})
}

export async function setPhotoCaptionAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairSetCaptionSchema.safeParse({
    photo_id: formData.get('photo_id'),
    caption: formData.get('caption'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: photo } = await ctx.supabase
    .from('repair_ticket_photos')
    .select('id, tenant_id, ticket_id')
    .eq('id', v.photo_id)
    .is('deleted_at', null)
    .maybeSingle()
  if (!photo) return { error: 'not_found' }
  const { supabase, userId } = await requirePermission(
    photo.tenant_id,
    'repair.tickets',
  )

  const { error } = await supabase
    .from('repair_ticket_photos')
    .update({ caption: v.caption })
    .eq('id', v.photo_id)
    .eq('tenant_id', photo.tenant_id)
  if (error) return { error: error.message }

  await logAudit({
    tenantId: photo.tenant_id,
    userId,
    action: 'photo_caption',
    tableName: 'repair_ticket_photos',
    recordId: v.photo_id,
    changes: { caption: v.caption },
  })

  revalidatePath(`/repair/${photo.ticket_id}`)
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

// ── Timer ──────────────────────────────────────────────────────────────────

export async function startTimerAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairTimeStartSchema.safeParse({
    ticket_id: formData.get('ticket_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(
    v.ticket_id,
    'repair.bench',
  )
  // No time on a closed ticket (picked up, abandoned, voided).
  if (ticket.is_locked || TIMER_CLOSED_STATUSES.has(ticket.status as RepairStatus)) {
    return { error: 'ticket_closed' }
  }
  if (!(await itemsReceived(supabase, tenantId, ticket.id))) return { error: 'receipt_required' }

  // One job at a time: a technician's running timers.
  const { data: running } = await supabase
    .from('repair_time_logs')
    .select('id, ticket_id')
    .eq('tenant_id', tenantId)
    .eq('technician_id', userId)
    .is('stopped_at', null)
  if ((running ?? []).some((r) => r.ticket_id === ticket.id)) {
    return { error: 'timerAlreadyRunning' }
  }
  // Starting this job stops the one they were on, so the same minutes are
  // never counted as labor on two tickets.
  const elsewhere = running ?? []
  if (elsewhere.length > 0) {
    const stoppedAt = new Date().toISOString()
    const { error: stopError } = await supabase
      .from('repair_time_logs')
      .update({ stopped_at: stoppedAt })
      .eq('tenant_id', tenantId)
      .in('id', elsewhere.map((r) => r.id))
      .is('stopped_at', null)
    if (stopError) return { error: stopError.message }
    for (const r of elsewhere) {
      await logAudit({
        tenantId,
        userId,
        action: 'timer_stop',
        tableName: 'repair_time_logs',
        recordId: r.id,
        changes: { ticket_id: r.ticket_id, reason: 'switched_job', to_ticket_id: ticket.id },
      })
      revalidatePath(`/repair/${r.ticket_id}`)
    }
  }

  const { data: inserted, error } = await supabase
    .from('repair_time_logs')
    .insert({
      ticket_id: ticket.id,
      tenant_id: tenantId,
      technician_id: userId,
      started_at: new Date().toISOString(),
      notes: v.notes,
    })
    .select('id')
    .single()
  if (error) return { error: error.message }

  await logAudit({
    tenantId,
    userId,
    action: 'timer_start',
    tableName: 'repair_time_logs',
    recordId: inserted?.id ?? ticket.id,
    changes: { ticket_id: ticket.id },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

export async function stopTimerAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = repairTimeStopSchema.safeParse({
    time_log_id: formData.get('time_log_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: log } = await ctx.supabase
    .from('repair_time_logs')
    .select('id, tenant_id, ticket_id, technician_id, stopped_at')
    .eq('id', v.time_log_id)
    .maybeSingle()
  if (!log) return { error: 'timerNotFound' }
  if (log.stopped_at != null) return { error: 'timerNotFound' }
  if (log.technician_id !== ctx.userId) return { error: 'notAuthorized' }
  const { supabase, userId } = await requirePermission(log.tenant_id, 'repair.bench')

  const patch: RepairTimeLogUpdate = {
    stopped_at: new Date().toISOString(),
  }
  if (v.notes) patch.notes = v.notes

  const { error } = await supabase
    .from('repair_time_logs')
    .update(patch)
    .eq('id', v.time_log_id)
    .eq('tenant_id', log.tenant_id)
  if (error) return { error: error.message }

  await logAudit({
    tenantId: log.tenant_id,
    userId,
    action: 'timer_stop',
    tableName: 'repair_time_logs',
    recordId: v.time_log_id,
    changes: { ticket_id: log.ticket_id },
  })

  revalidatePath(`/repair/${log.ticket_id}`)
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

// ── Envelope number ────────────────────────────────────────────────────────

/**
 * Set or change the ticket's envelope number (patches/0188). The shop's own
 * label, not money, so any status may carry one (the ticket lock does not
 * cover it). Clearing it is refused: a ticket opens with one and keeps one.
 * Audited.
 */
export async function setRepairTrackingAction(input: {
  ticket_id: string
  tracking_number: string
}): Promise<{ ok: true; tracking_number: string } | { ok: false; error: 'validation_failed' | 'generic' }> {
  const id = String(input.ticket_id ?? '')
  const parsed = envelopeNumberSchema.safeParse(input.tracking_number ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id) || !parsed.success || parsed.data == null) {
    return { ok: false, error: 'validation_failed' }
  }
  const next = parsed.data

  const { ticket, supabase, userId, tenantId } = await resolveTicketScope(id)

  const { data: before } = await supabase
    .from('repair_tickets')
    .select('tracking_number')
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const { data: saved, error } = await supabase
    .from('repair_tickets')
    .update({ tracking_number: next, updated_by: userId })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
    .select('id')
  if (error || !saved?.length) {
    console.error('[repair.envelope]', error?.message ?? 'no row changed')
    return { ok: false, error: 'generic' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { tracking_number: { from: before?.tracking_number ?? null, to: next } },
  })

  revalidatePath(`/repair/${ticket.id}`)
  revalidatePath('/repair')
  return { ok: true, tracking_number: next }
}
