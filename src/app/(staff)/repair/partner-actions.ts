'use server'

/**
 * Repair handoff R3 — Sol store to Sol store (patches/0334).
 *
 *   approvePartnerQuoteAction  the STORE approves its Sol workshop's quote
 *                              (D5): approveRepairQuote on the workshop's
 *                              ticket — the one approver (rule 35).
 *                              'repair.send_out'.
 *   shipBackAction             the WORKSHOP ships the finished job back:
 *                              repair_partner_ship_back. 'repair.tickets'.
 *   setPartnerPausedAction     the WORKSHOP stops / resumes taking a store's
 *                              jobs. 'repair.manage'.
 *   record / void charge payment  the WORKSHOP records what a partner store
 *                              paid (paid outside Sol, D3).
 *                              'repair.partner_charges'.
 *
 * Every write is a 0334 function run with the admin client after the check;
 * the store named is always the caller's active store.
 */

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { approveRepairQuote } from '@/lib/repair/quote'
import { copyPhotosToStore } from '@/lib/repair/partners-server'
import { sendoutContext } from '@/lib/repair/sendout-server'
import { PARTNER_PAY_METHODS, partnerErrorCode, type PartnerError } from '@/lib/repair/partners'

const UUID = z.string().uuid()

export type PartnerResult = { ok: true } | { ok: false; error: PartnerError | 'illegalTransition' | 'quote_required' }

async function storeScope(key: 'repair.tickets' | 'repair.manage' | 'repair.partner_charges') {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, key)
  const admin = createAdminClient()
  const { data: tenant } = await admin.from('tenants').select('has_repair').eq('id', ctx.tenantId).maybeSingle()
  if (!tenant?.has_repair) redirect('/dashboard')
  return { tenantId: ctx.tenantId, userId, admin }
}

// ── The store approves its Sol workshop's quote ──────────────────────────────

export async function approvePartnerQuoteAction(sendoutId: string, ticketId: string): Promise<PartnerResult> {
  const { tenantId, userId, admin } = await sendoutContext()
  if (!UUID.safeParse(sendoutId).success) return { ok: false, error: 'invalid' }
  const { data: s } = await admin
    .from('repair_sendouts')
    .select('id, status, partner_ticket_id, partner_status, sendout_number')
    .eq('id', sendoutId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (!s?.partner_ticket_id) return { ok: false, error: 'repair_partner_not_partner_job' }
  if (s.status !== 'out' || s.partner_status !== 'awaiting_approval') return { ok: false, error: 'illegalTransition' }
  const { data: bt } = await admin
    .from('repair_tickets')
    .select('id, tenant_id, status, assigned_to, quote_amount')
    .eq('id', s.partner_ticket_id)
    .eq('partner_sendout_id', s.id)
    .maybeSingle()
  if (!bt) return { ok: false, error: 'repair_partner_not_partner_job' }
  const { data: me } = await admin.from('tenants').select('name, dba').eq('id', tenantId).maybeSingle()
  const res = await approveRepairQuote({
    supabase: admin,
    tenantId: bt.tenant_id,
    userId,
    ticket: bt,
    atDropoff: false,
    notes: `Approved by ${me?.dba?.trim() || me?.name || 'the store'} (${s.sendout_number})`,
  })
  if ('error' in res) return { ok: false, error: res.error === 'quote_required' ? 'quote_required' : 'illegalTransition' }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_partner_quote_approve',
    tableName: 'repair_sendouts',
    recordId: s.id,
    changes: { workshop_ticket: bt.id, quote: bt.quote_amount },
  })
  revalidatePath(`/repair/${ticketId}`)
  revalidatePath('/repair/workshops')
  return { ok: true }
}

// ── The workshop ships the job back ──────────────────────────────────────────

export async function shipBackAction(ticketId: string, note: string): Promise<PartnerResult> {
  const { tenantId, userId, admin } = await storeScope('repair.tickets')
  if (!UUID.safeParse(ticketId).success) return { ok: false, error: 'invalid' }
  const cleanNote = String(note ?? '').trim().slice(0, 500)
  const { data, error } = await admin.rpc('repair_partner_ship_back', {
    p_tenant: tenantId,
    p_actor: userId,
    p_ticket: ticketId,
    p_note: cleanNote,
  })
  if (error || !data) return { ok: false, error: partnerErrorCode(error?.message) }
  const r = data as { sendout_id: string; price: number; store_ticket_id: string }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_partner_ship_back',
    tableName: 'repair_tickets',
    recordId: ticketId,
    changes: { sendout_id: r.sendout_id, price: r.price, note: cleanNote || null },
  })
  // The store sees the workshop's work photos on its send-out (copies).
  after(() => copyPhotosToStore(createAdminClient(), ticketId).then(() => undefined))
  revalidatePath(`/repair/${ticketId}`)
  revalidatePath('/repair')
  revalidatePath('/repair/incoming')
  return { ok: true }
}

// ── The workshop pauses a store ──────────────────────────────────────────────

export async function setPartnerPausedAction(partnershipId: string, paused: boolean): Promise<PartnerResult> {
  const { tenantId, userId, admin } = await storeScope('repair.manage')
  if (!UUID.safeParse(partnershipId).success) return { ok: false, error: 'invalid' }
  const { data, error } = await admin.rpc('repair_partnership_pause', {
    p_tenant: tenantId,
    p_actor: userId,
    p_id: partnershipId,
    p_paused: paused,
  })
  if (error) return { ok: false, error: partnerErrorCode(error.message) }
  if ((data as { changed: boolean }).changed) {
    await logAudit({ tenantId, userId, action: 'repair_partner_pause', tableName: 'repair_partnerships', recordId: partnershipId, changes: { paused } })
  }
  revalidatePath('/repair/incoming')
  return { ok: true }
}

// ── Receivables: what a partner store paid ───────────────────────────────────

const paySchema = z.object({
  chargeId: UUID,
  amount: z.number().positive().max(1e9),
  method: z.enum(PARTNER_PAY_METHODS),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reference: z.string().trim().max(120),
})

export async function recordChargePaymentAction(input: z.input<typeof paySchema>): Promise<PartnerResult> {
  const { tenantId, userId, admin } = await storeScope('repair.partner_charges')
  const parsed = paySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const { data, error } = await admin.rpc('repair_partner_charge_pay', {
    p_tenant: tenantId,
    p_actor: userId,
    p_charge: v.chargeId,
    p_amount: v.amount,
    p_method: v.method,
    p_paid_on: v.paidOn,
    p_reference: v.reference,
  })
  if (error || !data) return { ok: false, error: partnerErrorCode(error?.message) }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_partner_charge_pay',
    tableName: 'repair_partner_charges',
    recordId: v.chargeId,
    changes: { amount: v.amount, method: v.method, paid_on: v.paidOn, reference: v.reference || null },
  })
  revalidatePath('/accounting/receivables')
  return { ok: true }
}

export async function voidChargePaymentAction(paymentId: string, reason: string): Promise<PartnerResult> {
  const { tenantId, userId, admin } = await storeScope('repair.partner_charges')
  if (!UUID.safeParse(paymentId).success) return { ok: false, error: 'invalid' }
  const why = String(reason ?? '').trim()
  if (why.length < 3 || why.length > 500) return { ok: false, error: 'repair_partner_reason_required' }
  const { data, error } = await admin.rpc('repair_partner_charge_payment_void', {
    p_tenant: tenantId,
    p_actor: userId,
    p_payment: paymentId,
    p_reason: why,
  })
  if (error || !data) return { ok: false, error: partnerErrorCode(error?.message) }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_partner_charge_payment_void',
    tableName: 'repair_partner_charge_payments',
    recordId: paymentId,
    changes: { reason: why, amount: (data as { amount: number }).amount },
  })
  revalidatePath('/accounting/receivables')
  return { ok: true }
}
