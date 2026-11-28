'use server'

/**
 * My jobs — the technician's weights on each item (patches/0132).
 *
 *   confirmReceiptAction  weight + karat as the tech reads them when taking
 *                         the piece to the bench. Required before any time
 *                         goes on the job (start / claim refuse without it).
 *   finishJobAction       the weight when the work is done, then the job goes
 *                         to QA through sendToQaAction (one path for that).
 *                         The bench materials open on the job are weighed
 *                         first (patches/0136).
 *   markMaterialAction / unmarkMaterialAction / weighMaterialsAction
 *                         bench materials on a job: mark from the tech's own
 *                         bench, weigh what is left on Stop / Finish.
 *
 * Only the technician on the job, or an owner / manager, may write them.
 * Differences from intake are recorded in a note on the ticket, never refused.
 */

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import {
  allReceived,
  cleanKarat,
  fmtGramsChange,
  gramsChange,
  parseGrams,
  sameKarat,
} from '@/lib/repair/item-weights'
import { sendToQaAction, stopTimerAction } from '../[id]/actions'
import { createAdminClient } from '@/lib/supabase/admin'
import { materialErrorToken, parseScaleGrams } from '@/lib/repair/bench-materials'
import { weighUse } from '@/lib/repair/bench-materials-server'
import type { TenantRole } from '@/types/database-aliases'

type Result = { ok?: boolean; error?: string }

const TECH_ROLES: TenantRole[] = ['owner', 'manager', 'repair_tech', 'chain_admin']
const LEAD_ROLES = new Set<TenantRole>(['owner', 'manager', 'chain_admin'])
const CLOSED = new Set(['picked_up', 'abandoned', 'voided'])

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The ticket, its live items, and the caller — after the role check. */
async function loadJob(ticketId: string) {
  if (!UUID.test(ticketId)) return { error: 'validation_failed' as const }
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { supabase, userId } = await requireRoleInTenant(ctx.tenantId, TECH_ROLES)
  const tenantId = ctx.tenantId
  const { data: ticket } = await supabase
    .from('repair_tickets')
    .select('id, status, is_locked, assigned_to')
    .eq('id', ticketId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!ticket) return { error: 'not_found' as const }
  if (ticket.is_locked || CLOSED.has(ticket.status)) return { error: 'ticket_closed' as const }
  // The technician on the job, or a lead.
  const isLead = !!ctx.tenantRole && LEAD_ROLES.has(ctx.tenantRole)
  if (ticket.assigned_to !== userId && !isLead) {
    return { error: 'notAuthorized' as const }
  }
  const { data: items } = await supabase
    .from('repair_ticket_line_items')
    .select('id, line_index, title, karat, weight_grams, received_weight_grams, received_karat, received_at, final_weighed_at')
    .eq('tenant_id', tenantId)
    .eq('ticket_id', ticket.id)
    .is('deleted_at', null)
    .order('line_index', { ascending: true })
  return { ticket, items: items ?? [], supabase, userId, tenantId, isLead }
}

/** Reads item_<n>_id + the named fields for every item of the ticket. */
function readItems(formData: FormData, ids: readonly string[], field: string): Map<string, string> {
  const out = new Map<string, string>()
  const count = Number(formData.get('item_count') ?? 0)
  for (let i = 0; i < count && i < 50; i++) {
    const id = String(formData.get(`item_${i}_id`) ?? '')
    if (ids.includes(id)) out.set(id, String(formData.get(`item_${i}_${field}`) ?? ''))
  }
  return out
}

export async function confirmReceiptAction(formData: FormData): Promise<Result> {
  const job = await loadJob(String(formData.get('ticket_id') ?? ''))
  if ('error' in job) return { error: job.error }
  const { ticket, items, supabase, userId, tenantId } = job
  if (items.length === 0) return { error: 'no_items' }

  const ids = items.map((i) => i.id)
  const weights = readItems(formData, ids, 'weight')
  const karats = readItems(formData, ids, 'karat')
  const now = new Date().toISOString()
  const diffs: string[] = []

  for (const it of items) {
    const grams = parseGrams(weights.get(it.id))
    if (grams == null) return { error: 'weight_required' }
    const karat = cleanKarat(karats.get(it.id))
    const { error } = await supabase
      .from('repair_ticket_line_items')
      .update({ received_weight_grams: grams, received_karat: karat, received_at: now, received_by: userId })
      .eq('id', it.id)
      .eq('tenant_id', tenantId)
    if (error) return { error: error.message }

    const intake = it.weight_grams == null ? null : Number(it.weight_grams)
    const d = gramsChange(intake, grams)
    const label = `#${it.line_index} ${it.title}`
    if (d != null) diffs.push(`${label}: intake ${intake}g, received ${grams}g (${fmtGramsChange(d)})`)
    if (!sameKarat(it.karat, karat)) diffs.push(`${label}: intake ${it.karat ?? '—'}, received ${karat ?? '—'}`)
  }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'note',
    notes: diffs.length
      ? `Received at the bench — differs from intake: ${diffs.join('; ')}`
      : 'Received at the bench: weight and karat match intake.',
    performed_by: userId,
  })
  await logAudit({
    tenantId,
    userId,
    action: 'repair_item_received',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: {
      items: items.map((it) => ({
        id: it.id,
        weight: parseGrams(weights.get(it.id)),
        karat: cleanKarat(karats.get(it.id)),
      })),
      differences: diffs,
    },
  })

  revalidatePath('/repair/my-jobs')
  revalidatePath(`/repair/${ticket.id}`)
  return { ok: true }
}

export async function finishJobAction(formData: FormData): Promise<Result> {
  const job = await loadJob(String(formData.get('ticket_id') ?? ''))
  if ('error' in job) return { error: job.error }
  const { ticket, items, supabase, userId, tenantId } = job
  if (ticket.status !== 'in_progress') return { error: 'illegalTransition' }
  if (!allReceived(items)) return { error: 'receipt_required' }

  const ids = items.map((i) => i.id)
  const weights = readItems(formData, ids, 'final_weight')
  const parsed = items.map((it) => ({ it, grams: parseGrams(weights.get(it.id)) }))
  if (parsed.some((p) => p.grams == null)) return { error: 'weight_required' }

  // The bench materials open on this job are weighed first: the job's
  // material cost is known before it goes to QA.
  const admin = createAdminClient()
  const { data: openUses } = await admin
    .from('repair_material_uses')
    .select('id, technician_id')
    .eq('tenant_id', tenantId)
    .eq('ticket_id', ticket.id)
    .is('closed_at', null)
    .is('deleted_at', null)
  const readings = readMaterialReadings(formData)
  if ((openUses ?? []).some((u) => !readings.has(u.id))) return { error: 'material_weigh_required' }
  const weighed = await weighReadings(admin, tenantId, userId, job.isLead, readings, openUses ?? [])
  if (weighed.error) return { error: weighed.error }

  const now = new Date().toISOString()
  const changes: string[] = []
  for (const { it, grams } of parsed) {
    const { error } = await supabase
      .from('repair_ticket_line_items')
      .update({ final_weight_grams: grams, final_weighed_at: now, final_weighed_by: userId })
      .eq('id', it.id)
      .eq('tenant_id', tenantId)
    if (error) return { error: error.message }
    const before = it.received_weight_grams == null ? null : Number(it.received_weight_grams)
    const d = gramsChange(before, grams)
    changes.push(`#${it.line_index} ${it.title}: ${grams}g${d != null ? ` (${fmtGramsChange(d)})` : ''}`)
  }

  await supabase.from('repair_ticket_events').insert({
    ticket_id: ticket.id,
    tenant_id: tenantId,
    event_type: 'note',
    notes: `Finished — ending weight: ${changes.join('; ')}`,
    performed_by: userId,
  })
  await logAudit({
    tenantId,
    userId,
    action: 'repair_item_finished',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: { items: parsed.map(({ it, grams }) => ({ id: it.id, final_weight: grams })) },
  })

  // Off to QA — the one path that moves a job there (stops the timer too).
  const fd = new FormData()
  fd.set('ticket_id', ticket.id)
  const qa = await sendToQaAction(fd)
  if (qa.error) return { error: qa.error }

  revalidatePath('/repair/my-jobs')
  revalidatePath(`/repair/${ticket.id}`)
  return { ok: true }
}

// ── Bench materials (patches/0136) ─────────────────────────────────────────

/** use_count + use_<n>_id / use_<n>_end → use id → grams on the scale. */
function readMaterialReadings(formData: FormData): Map<string, number | null> {
  const out = new Map<string, number | null>()
  const count = Number(formData.get('use_count') ?? 0)
  for (let i = 0; i < count && i < 50; i++) {
    const id = String(formData.get(`use_${i}_id`) ?? '')
    if (UUID.test(id)) out.set(id, parseScaleGrams(formData.get(`use_${i}_end`)))
  }
  return out
}

/**
 * Weighs each reading against its open use. Only the use's own technician,
 * or a lead, may weigh it. Stops at the first refusal (the ones before it
 * stay weighed — each is its own record).
 */
async function weighReadings(
  admin: ReturnType<typeof createAdminClient>,
  tenantId: string,
  userId: string,
  isLead: boolean,
  readings: Map<string, number | null>,
  uses: ReadonlyArray<{ id: string; technician_id: string }>,
): Promise<{ error?: string }> {
  const byId = new Map(uses.map((u) => [u.id, u]))
  for (const [useId, end] of readings) {
    const use = byId.get(useId)
    if (!use) return { error: 'material_use_not_found' }
    if (use.technician_id !== userId && !isLead) return { error: 'notAuthorized' }
    if (end == null) return { error: 'material_grams_invalid' }
    const res = await weighUse({ admin, tenantId, useId, endGrams: end, actor: userId })
    if (!res.ok) return { error: res.error }
    await logAudit({
      tenantId,
      userId,
      action: 'repair_material_weigh',
      tableName: 'repair_material_uses',
      recordId: useId,
      changes: { end_grams: end, used_grams: res.used, cost: res.cost },
    })
  }
  return {}
}

/** The caller at the current tenant, for the bench actions. */
async function benchCaller() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireRoleInTenant(ctx.tenantId, TECH_ROLES)
  const isLead = !!ctx.tenantRole && LEAD_ROLES.has(ctx.tenantRole)
  return { tenantId: ctx.tenantId, userId, isLead, admin: createAdminClient() }
}

/** Marks a material from the caller's own bench on a job. */
export async function markMaterialAction(ticketId: string, materialId: string): Promise<Result> {
  if (!UUID.test(materialId)) return { error: 'validation_failed' }
  const job = await loadJob(ticketId)
  if ('error' in job) return { error: job.error }
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('repair_material_mark', {
    p_tenant_id: job.tenantId,
    p_ticket_id: job.ticket.id,
    p_material_id: materialId,
    p_technician_id: job.userId,
    p_actor: job.userId,
  })
  if (error) {
    const token = materialErrorToken(error.message)
    // Which job it is open on, for the message.
    return { error: token === 'material_open_elsewhere' ? `${token}:${error.details ?? ''}` : token }
  }
  await logAudit({
    tenantId: job.tenantId,
    userId: job.userId,
    action: 'repair_material_mark',
    tableName: 'repair_material_uses',
    recordId: data ?? job.ticket.id,
    changes: { ticket_id: job.ticket.id, material_id: materialId },
  })
  revalidatePath('/repair/my-jobs')
  revalidatePath(`/repair/${job.ticket.id}`)
  return { ok: true }
}

/** Removes a mark that was never weighed (nothing was used). */
export async function unmarkMaterialAction(useId: string): Promise<Result> {
  if (!UUID.test(useId)) return { error: 'validation_failed' }
  const { tenantId, userId, isLead, admin } = await benchCaller()
  const { data: use } = await admin
    .from('repair_material_uses')
    .select('id, ticket_id, technician_id')
    .eq('id', useId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (!use) return { error: 'material_use_not_found' }
  if (use.technician_id !== userId && !isLead) return { error: 'notAuthorized' }
  const { error } = await admin.rpc('repair_material_unmark', {
    p_tenant_id: tenantId,
    p_use_id: useId,
    p_actor: userId,
  })
  if (error) return { error: materialErrorToken(error.message) }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_material_unmark',
    tableName: 'repair_material_uses',
    recordId: useId,
    changes: { ticket_id: use.ticket_id },
  })
  revalidatePath('/repair/my-jobs')
  revalidatePath(`/repair/${use.ticket_id}`)
  return { ok: true }
}

/**
 * Weighs open materials (use_count / use_<n>_id / use_<n>_end), then — with
 * time_log_id — stops the timer: a Stop on a job with materials marked.
 * Without time_log_id it only weighs (the bench panel's Weigh, Bench stock).
 */
export async function weighMaterialsAction(formData: FormData): Promise<Result> {
  const { tenantId, userId, isLead, admin } = await benchCaller()
  const readings = readMaterialReadings(formData)
  if (readings.size > 0) {
    const { data: uses } = await admin
      .from('repair_material_uses')
      .select('id, ticket_id, technician_id')
      .eq('tenant_id', tenantId)
      .in('id', [...readings.keys()])
      .is('closed_at', null)
      .is('deleted_at', null)
    const res = await weighReadings(admin, tenantId, userId, isLead, readings, uses ?? [])
    if (res.error) return { error: res.error }
    for (const t of new Set((uses ?? []).map((u) => u.ticket_id))) revalidatePath(`/repair/${t}`)
  }
  const logId = formData.get('time_log_id')
  if (typeof logId === 'string' && logId) {
    const fd = new FormData()
    fd.set('time_log_id', logId)
    const stop = await stopTimerAction(fd)
    if (stop.error) return { error: stop.error }
  }
  revalidatePath('/repair/my-jobs')
  revalidatePath('/repair/bench-stock')
  return { ok: true }
}
