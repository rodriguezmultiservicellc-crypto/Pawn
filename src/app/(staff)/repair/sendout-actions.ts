'use server'

/**
 * Repair send-outs to an outside workshop (patches/0331). Permission
 * 'repair.send_out' (sendoutContext) first, then the admin client calls the
 * ONE writer of each change: repair_sendout_create / _update / _receive /
 * _close. Marking a send-out LOST and changing the store's workshop mode
 * also need 'repair.manage'. Photos are confirmed in this store's intake
 * folder before anything is written (rule 28).
 */

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { copyPhotosToWorkshop } from '@/lib/repair/partners-server'
import { logAudit } from '@/lib/audit'
import { hasPermission } from '@/lib/supabase/guards'
import { confirmIntakePhotos } from '@/lib/uploads/intake-photos-server'
import { loadBagCandidates, loadWorkshops, sendoutContext, type BagCandidate, type WorkshopView } from '@/lib/repair/sendout-server'
import {
  SENDOUT_BACK_OUTCOMES,
  SENDOUT_CLOSE_KINDS,
  WORKSHOP_MODES,
  sendoutErrorCode,
  sendoutErrorItem,
  type SendoutError,
} from '@/lib/repair/sendout'

const UUID = z.string().uuid()
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const dateOrNull = z
  .string()
  .trim()
  .transform((s) => (s === '' ? null : s))
  .refine((s) => s === null || ISO_DATE.test(s), 'date')
const textOrNull = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === '' ? null : s))
const money = z.number().min(0).max(1e9).nullable()
const grams = z.number().positive().max(999999)

export type SendoutResult = { ok: true; id?: string; number?: string; billId?: string | null; billNumber?: string | null } | { ok: false; error: SendoutError | 'invalid'; item?: number | null }

function fail(message: string | undefined): SendoutResult {
  return { ok: false, error: sendoutErrorCode(message), item: sendoutErrorItem(message) }
}

function refresh(ticketId?: string) {
  revalidatePath('/repair')
  revalidatePath('/repair/workshops')
  revalidatePath('/inventory/receiving')
  if (ticketId) revalidatePath(`/repair/${ticketId}`)
}

/** The photo paths a dialog sent → [{ path, line_item_id? }] once each is
 *  this store's and in storage; null = refuse the whole step. */
async function confirmPhotos(
  tenantId: string,
  photos: Array<{ path: string; lineItemId?: string | null }>,
): Promise<Array<{ path: string; line_item_id: string | null }> | null> {
  if (photos.length === 0) return []
  if (photos.length > 12) return null
  const checked = await confirmIntakePhotos(JSON.stringify(photos.map((p) => p.path).slice(0, 6)), tenantId, 'repair-photos')
  const rest = photos.length > 6 ? await confirmIntakePhotos(JSON.stringify(photos.slice(6).map((p) => p.path)), tenantId, 'repair-photos') : { ok: true as const, paths: [] }
  if (!checked.ok || !rest.ok) return null
  return photos.map((p) => ({ path: p.path, line_item_id: p.lineItemId ?? null }))
}

const photoList = z.array(z.object({ path: z.string().max(300), lineItemId: UUID.nullable().optional() })).max(12)

// ── Send out ─────────────────────────────────────────────────────────────────

const sendSchema = z.object({
  ticketId: UUID,
  vendorId: UUID,
  items: z.array(z.object({ lineItemId: UUID, weightOut: grams })).min(1).max(50),
  work: textOrNull(1000),
  expectedBack: dateOrNull,
  declaredValue: money,
  quote: money,
  previousId: UUID.nullable(),
  photos: photoList,
})

export async function sendOutAction(input: z.input<typeof sendSchema>): Promise<SendoutResult> {
  const { tenantId, userId, admin } = await sendoutContext()
  const parsed = sendSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const photos = await confirmPhotos(tenantId, v.photos)
  if (!photos) return { ok: false, error: 'photos_not_found' }

  const { data, error } = await admin.rpc('repair_sendout_create', {
    p_tenant: tenantId,
    p_actor: userId,
    p_ticket: v.ticketId,
    p_vendor: v.vendorId,
    p_items: v.items.map((i) => ({ line_item_id: i.lineItemId, weight_out: i.weightOut })),
    p_work: v.work ?? '',
    p_expected_back: v.expectedBack as string,
    p_declared_value: v.declaredValue as number,
    p_quote: v.quote as number,
    p_previous: v.previousId as string,
    p_photos: photos,
  })
  if (error || !data) return fail(error?.message)
  const r = data as { id: string; number: string; expected_back: string | null; partner: { ticket_id: string } | null }
  // A Sol workshop (patches/0334) gets copies of the item photos on its ticket.
  if (r.partner) after(() => copyPhotosToWorkshop(createAdminClient(), r.id).then(() => undefined))

  await logAudit({
    tenantId,
    userId,
    action: 'repair_sendout_create',
    tableName: 'repair_sendouts',
    recordId: r.id,
    changes: {
      number: r.number,
      ticket_id: v.ticketId,
      vendor_id: v.vendorId,
      items: v.items,
      expected_back: r.expected_back,
      declared_value: v.declaredValue,
      quote: v.quote,
      photos: photos.length,
      previous_id: v.previousId,
      workshop_ticket: r.partner?.ticket_id ?? null,
    },
  })
  refresh(v.ticketId)
  return { ok: true, id: r.id, number: r.number }
}

// ── While out: quote + expected back ─────────────────────────────────────────

const updateSchema = z.object({ sendoutId: UUID, ticketId: UUID, quote: money, expectedBack: dateOrNull })

export async function updateSendoutAction(input: z.input<typeof updateSchema>): Promise<SendoutResult> {
  const { tenantId, userId, admin } = await sendoutContext()
  const parsed = updateSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const { data, error } = await admin.rpc('repair_sendout_update', {
    p_tenant: tenantId,
    p_actor: userId,
    p_sendout: v.sendoutId,
    p_quote: v.quote as number,
    p_expected_back: v.expectedBack as string,
  })
  if (error) return fail(error.message)
  await logAudit({ tenantId, userId, action: 'repair_sendout_update', tableName: 'repair_sendouts', recordId: v.sendoutId, changes: data as Record<string, unknown> })
  refresh(v.ticketId)
  return { ok: true }
}

// ── Back from the workshop ───────────────────────────────────────────────────

const receiveSchema = z.object({
  sendoutId: UUID,
  ticketId: UUID,
  outcome: z.enum(SENDOUT_BACK_OUTCOMES),
  items: z.array(z.object({ lineItemId: UUID, weightBack: grams })).min(1).max(50),
  finalCost: money,
  note: textOrNull(500),
  photos: photoList,
})

export async function receiveSendoutAction(input: z.input<typeof receiveSchema>): Promise<SendoutResult> {
  const { tenantId, userId, admin } = await sendoutContext()
  const parsed = receiveSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const photos = await confirmPhotos(tenantId, v.photos)
  if (!photos) return { ok: false, error: 'photos_not_found' }

  const { data, error } = await admin.rpc('repair_sendout_receive', {
    p_tenant: tenantId,
    p_actor: userId,
    p_sendout: v.sendoutId,
    p_outcome: v.outcome,
    p_items: v.items.map((i) => ({ line_item_id: i.lineItemId, weight_back: i.weightBack })),
    p_final_cost: v.finalCost as number,
    p_note: v.note ?? '',
    p_photos: photos,
  })
  if (error || !data) return fail(error?.message)
  const r = data as { status: string; bill_id: string | null; bill_number: string | null }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_sendout_receive',
    tableName: 'repair_sendouts',
    recordId: v.sendoutId,
    changes: { outcome: v.outcome, items: v.items, final_cost: v.finalCost, bill: r.bill_number, note: v.note, photos: photos.length },
  })
  refresh(v.ticketId)
  return { ok: true, billId: r.bill_id, billNumber: r.bill_number }
}

// ── Closed without coming back ───────────────────────────────────────────────

const closeSchema = z.object({ sendoutId: UUID, ticketId: UUID, kind: z.enum(SENDOUT_CLOSE_KINDS), note: z.string().trim().min(3).max(500) })

export async function closeSendoutAction(input: z.input<typeof closeSchema>): Promise<SendoutResult> {
  const { tenantId, userId, admin } = await sendoutContext()
  const parsed = closeSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  // Writing off a customer's piece as lost is a manager's call.
  if (v.kind === 'lost' && !(await hasPermission(tenantId, 'repair.manage'))) return { ok: false, error: 'not_allowed' }
  const { error } = await admin.rpc('repair_sendout_close', {
    p_tenant: tenantId,
    p_actor: userId,
    p_sendout: v.sendoutId,
    p_kind: v.kind,
    p_note: v.note,
  })
  if (error) return fail(error.message)
  await logAudit({ tenantId, userId, action: 'repair_sendout_close', tableName: 'repair_sendouts', recordId: v.sendoutId, changes: { kind: v.kind, note: v.note } })
  refresh(v.ticketId)
  return { ok: true }
}

// ── Workshops (vendors marked as one) ────────────────────────────────────────

const workshopSchema = z.object({
  id: UUID.nullable(),
  name: z.string().trim().min(1).max(120),
  contactName: textOrNull(120),
  phone: textOrNull(40),
  email: textOrNull(200),
  turnaroundDays: z.number().int().min(1).max(365).nullable(),
  netDays: z.number().int().min(1).max(365).nullable(),
})

export type WorkshopResult = { ok: true; id: string } | { ok: false; error: 'invalid' | 'duplicate' | 'failed' }

/** Add a workshop, or change one (a vendor marked is_repair_workshop). */
export async function saveWorkshopAction(input: z.input<typeof workshopSchema>): Promise<WorkshopResult> {
  const { tenantId, userId, admin } = await sendoutContext()
  const parsed = workshopSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const row = {
    name: v.name,
    contact_name: v.contactName,
    phone: v.phone,
    email: v.email,
    workshop_turnaround_days: v.turnaroundDays,
    workshop_net_days: v.netDays,
    is_repair_workshop: true,
  }
  const { data, error } = v.id
    ? await admin
        .from('vendors')
        .update({ ...row, updated_at: new Date().toISOString() })
        .eq('id', v.id)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .select('id')
        .single()
    : await admin.from('vendors').insert({ ...row, tenant_id: tenantId, created_by: userId }).select('id').single()
  if (error || !data) return { ok: false, error: error?.code === '23505' ? 'duplicate' : 'failed' }
  await logAudit({ tenantId, userId, action: 'repair_workshop_save', tableName: 'vendors', recordId: data.id, changes: row })
  refresh()
  return { ok: true, id: data.id }
}

/** Mark an existing vendor as a workshop, or stop offering one (its send-outs stay). */
export async function setVendorWorkshopAction(vendorId: string, isWorkshop: boolean): Promise<{ ok: boolean }> {
  const { tenantId, userId, admin } = await sendoutContext()
  if (!UUID.safeParse(vendorId).success) return { ok: false }
  const { error } = await admin
    .from('vendors')
    .update({ is_repair_workshop: isWorkshop, updated_at: new Date().toISOString() })
    .eq('id', vendorId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  if (error) return { ok: false }
  await logAudit({ tenantId, userId, action: 'repair_workshop_save', tableName: 'vendors', recordId: vendorId, changes: { is_repair_workshop: isWorkshop } })
  refresh()
  return { ok: true }
}

/** The store's bench: in house, send everything out, or both ('repair.manage'). */
export async function setWorkshopModeAction(mode: string): Promise<{ ok: boolean; error?: 'not_allowed' | 'invalid' }> {
  const { tenantId, userId, admin } = await sendoutContext()
  if (!(await hasPermission(tenantId, 'repair.manage'))) return { ok: false, error: 'not_allowed' }
  const parsed = z.enum(WORKSHOP_MODES).safeParse(mode)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const { data: before } = await admin.from('settings').select('repair_workshop_mode').eq('tenant_id', tenantId).maybeSingle()
  const { error } = await admin.from('settings').update({ repair_workshop_mode: parsed.data }).eq('tenant_id', tenantId)
  if (error) return { ok: false }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_workshop_mode',
    tableName: 'settings',
    recordId: tenantId,
    changes: { old: before?.repair_workshop_mode ?? null, new: parsed.data },
  })
  revalidatePath('/', 'layout')
  return { ok: true }
}

// ── A bag: several tickets to one workshop in one trip (patches/0333) ────────

/** What the Send several popup needs, read when it opens (not on every page load). */
export async function loadSendSeveralAction(): Promise<{ ok: true; workshops: WorkshopView[]; candidates: BagCandidate[] } | { ok: false }> {
  const { tenantId, admin } = await sendoutContext()
  try {
    const [workshops, candidates] = await Promise.all([loadWorkshops(admin, tenantId), loadBagCandidates(admin, tenantId)])
    return { ok: true, workshops, candidates }
  } catch (err) {
    console.error('[repair.bag] load failed', err)
    return { ok: false }
  }
}

const bagSchema = z.object({
  vendorId: UUID,
  expectedBack: dateOrNull,
  notes: textOrNull(500),
  tickets: z
    .array(
      z.object({
        ticketId: UUID,
        items: z.array(z.object({ lineItemId: UUID, weightOut: grams })).min(1).max(50),
        work: textOrNull(1000),
        declaredValue: money,
      }),
    )
    .min(1)
    .max(100),
})

export type BagResult = { ok: true; id: string; number: string } | { ok: false; error: SendoutError | 'invalid'; item?: number | null }

export async function createBagAction(input: z.input<typeof bagSchema>): Promise<BagResult> {
  const { tenantId, userId, admin } = await sendoutContext()
  const parsed = bagSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const { data, error } = await admin.rpc('repair_sendout_bag_create', {
    p_tenant: tenantId,
    p_actor: userId,
    p_vendor: v.vendorId,
    p_tickets: v.tickets.map((t) => ({
      ticket_id: t.ticketId,
      items: t.items.map((i) => ({ line_item_id: i.lineItemId, weight_out: i.weightOut })),
      work: t.work,
      declared_value: t.declaredValue,
    })),
    p_expected_back: v.expectedBack as string,
    p_notes: v.notes ?? '',
  })
  if (error || !data) {
    const r = fail(error?.message)
    return r.ok ? { ok: false, error: 'failed' } : r
  }
  const r = data as { id: string; number: string; sendouts: Array<{ id: string; number: string }> }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_sendout_create',
    tableName: 'repair_sendout_bags',
    recordId: r.id,
    changes: { bag: r.number, vendor_id: v.vendorId, sendouts: r.sendouts.map((s) => s.number), tickets: v.tickets.length },
  })
  // Sol workshops get their photo copies (a no-op for an outside workshop).
  after(async () => {
    const a = createAdminClient()
    for (const s of r.sendouts) await copyPhotosToWorkshop(a, s.id)
  })
  for (const t of v.tickets.slice(0, 20)) revalidatePath(`/repair/${t.ticketId}`)
  refresh()
  return { ok: true, id: r.id, number: r.number }
}
