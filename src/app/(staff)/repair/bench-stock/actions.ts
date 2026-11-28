'use server'

/**
 * Repair > Bench stock (patches/0136) — owner / manager / chain_admin.
 *
 *   saveMaterialAction  add or rename a material, switch it on / off
 *   issueAction         grams to a technician at a cost per gram
 *   takeBackAction      grams back from a technician. Fewer than they hold:
 *                       the manager says whether the tech keeps the rest, it
 *                       is unaccounted (patches/0138) or lost (0137).
 *   resolveUnaccountedAction  found (tech / shop) or written off.
 *   countAction         weigh what a technician has: the difference is a
 *                       loss / gain on no job
 *
 * Balances move ONLY through the repair_material_* functions (service role,
 * after the role check — rule 10).
 */

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import {
  materialErrorToken,
  parseCostPerGram,
  parsePositiveGrams,
  parseScaleGrams,
} from '@/lib/repair/bench-materials'
import { r4 } from '@/lib/repair/billing'
import type { TenantRole } from '@/types/database-aliases'

type Result = { ok?: boolean; error?: string }

const LEAD_ROLES: TenantRole[] = ['owner', 'manager', 'chain_admin']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function lead() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireRoleInTenant(ctx.tenantId, LEAD_ROLES)
  return { tenantId: ctx.tenantId, userId, admin: createAdminClient() }
}

function done(): Result {
  revalidatePath('/repair/bench-stock')
  revalidatePath('/repair/my-jobs')
  return { ok: true }
}

const notes = (fd: FormData) => String(fd.get('notes') ?? '').trim().slice(0, 500) || null

export async function saveMaterialAction(formData: FormData): Promise<Result> {
  const { tenantId, userId, admin } = await lead()
  const id = String(formData.get('id') ?? '')
  const name = String(formData.get('name') ?? '').trim().replace(/\s+/g, ' ')
  if (name.length < 1 || name.length > 120) return { error: 'material_name_required' }
  const costRaw = String(formData.get('last_cost_per_gram') ?? '').trim()
  const cost = costRaw === '' ? null : parseCostPerGram(costRaw)
  if (costRaw !== '' && cost == null) return { error: 'material_cost_invalid' }
  const isActive = formData.get('is_active') !== 'false'

  if (id) {
    if (!UUID.test(id)) return { error: 'validation_failed' }
    const { error } = await admin
      .from('repair_materials')
      .update({ name, last_cost_per_gram: cost, is_active: isActive })
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
    if (error) return { error: saveError(error) }
    await logAudit({
      tenantId,
      userId,
      action: 'repair_material_update',
      tableName: 'repair_materials',
      recordId: id,
      changes: { name, last_cost_per_gram: cost, is_active: isActive },
    })
    return done()
  }

  const { data, error } = await admin
    .from('repair_materials')
    .insert({ tenant_id: tenantId, name, last_cost_per_gram: cost, created_by: userId })
    .select('id')
    .single()
  if (error) return { error: saveError(error) }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_material_create',
    tableName: 'repair_materials',
    recordId: data.id,
    changes: { name, last_cost_per_gram: cost },
  })
  return done()
}

function saveError(error: { code?: string; message: string }): string {
  if (error.code === '23505') return 'material_name_taken'
  return materialErrorToken(error.message)
}

function ids(formData: FormData): { materialId: string; techId: string } | null {
  const materialId = String(formData.get('material_id') ?? '')
  const techId = String(formData.get('technician_id') ?? '')
  return UUID.test(materialId) && UUID.test(techId) ? { materialId, techId } : null
}

export async function issueAction(formData: FormData): Promise<Result> {
  const { tenantId, userId, admin } = await lead()
  const who = ids(formData)
  if (!who) return { error: 'validation_failed' }
  const grams = parsePositiveGrams(formData.get('grams'))
  if (grams == null) return { error: 'material_grams_invalid' }
  const cost = parseCostPerGram(formData.get('cost_per_gram'))
  if (cost == null) return { error: 'material_cost_invalid' }
  const { data, error } = await admin.rpc('repair_material_issue', {
    p_tenant_id: tenantId,
    p_material_id: who.materialId,
    p_technician_id: who.techId,
    p_grams: grams,
    p_cost_per_gram: cost,
    p_notes: notes(formData) ?? '',
    p_actor: userId,
  })
  if (error) return { error: materialErrorToken(error.message) }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_material_issue',
    tableName: 'repair_material_events',
    recordId: data,
    changes: { material_id: who.materialId, technician_id: who.techId, grams, cost_per_gram: cost },
  })
  return done()
}

/** What the technician holds of a material now. */
async function heldGrams(admin: ReturnType<typeof createAdminClient>, tenantId: string, materialId: string, techId: string) {
  const { data } = await admin
    .from('repair_material_holdings')
    .select('grams')
    .eq('tenant_id', tenantId)
    .eq('material_id', materialId)
    .eq('technician_id', techId)
    .maybeSingle()
  return Number(data?.grams ?? 0)
}

/**
 * Flags a shortfall as unaccounted (patches/0138): `back` came back to the
 * shop, `left` is still with the tech, the rest is under investigation —
 * off the tech's bench, not a loss until written off.
 */
async function flagUnaccounted(args: {
  admin: ReturnType<typeof createAdminClient>
  tenantId: string
  userId: string
  materialId: string
  techId: string
  back: number
  left: number
  held: number
  notes: string | null
}): Promise<Result> {
  const { data, error } = await args.admin.rpc('repair_material_flag_unaccounted', {
    p_tenant_id: args.tenantId,
    p_material_id: args.materialId,
    p_technician_id: args.techId,
    p_grams_back: args.back,
    p_grams_left: args.left,
    p_notes: args.notes ?? '',
    p_actor: args.userId,
  })
  if (error) return { error: materialErrorToken(error.message) }
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'repair_material_flag',
    tableName: 'repair_material_discrepancies',
    recordId: data,
    changes: {
      material_id: args.materialId,
      technician_id: args.techId,
      held: args.held,
      grams_back: args.back,
      grams_left: args.left,
      grams_unaccounted: r4(args.held - args.back - args.left),
    },
  })
  return done()
}

/**
 * Grams back from a technician. Short of what they hold, the manager says
 * what happened to the rest (`rest`) — never silent:
 *   keep         the tech still has it (stays on their bench)
 *   unaccounted  nobody knows yet: flagged to look into (patches/0138)
 *   loss         they returned everything; the rest is gone (patches/0137)
 */
export async function takeBackAction(formData: FormData): Promise<Result> {
  const { tenantId, userId, admin } = await lead()
  const who = ids(formData)
  if (!who) return { error: 'validation_failed' }
  // 0 is allowed when nothing came back and the rest is flagged / lost.
  const grams = parseScaleGrams(formData.get('grams'))
  if (grams == null) return { error: 'material_grams_invalid' }
  const have = await heldGrams(admin, tenantId, who.materialId, who.techId)
  if (grams > have) return { error: 'material_not_enough' }
  const rest = String(formData.get('rest') ?? '')
  const short = grams < have
  if (short && rest !== 'keep' && rest !== 'unaccounted' && rest !== 'loss') {
    return { error: 'material_short_choice' }
  }

  if (short && rest === 'unaccounted') {
    return flagUnaccounted({
      admin, tenantId, userId, materialId: who.materialId, techId: who.techId,
      back: grams, left: 0, held: have, notes: notes(formData),
    })
  }

  if (short && rest === 'loss') {
    const { data: missing, error } = await admin.rpc('repair_material_return_all', {
      p_tenant_id: tenantId,
      p_material_id: who.materialId,
      p_technician_id: who.techId,
      p_grams_back: grams,
      p_notes: notes(formData) ?? '',
      p_actor: userId,
    })
    if (error) return { error: materialErrorToken(error.message) }
    await logAudit({
      tenantId,
      userId,
      action: 'repair_material_take_back',
      tableName: 'repair_material_holdings',
      recordId: who.materialId,
      changes: { technician_id: who.techId, grams_back: grams, grams_lost: missing, held: have },
    })
    return done()
  }

  if (grams <= 0) return { error: 'material_grams_invalid' }
  const { data, error } = await admin.rpc('repair_material_take_back', {
    p_tenant_id: tenantId,
    p_material_id: who.materialId,
    p_technician_id: who.techId,
    p_grams: grams,
    p_notes: notes(formData) ?? '',
    p_actor: userId,
  })
  if (error) return { error: materialErrorToken(error.message) }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_material_take_back',
    tableName: 'repair_material_events',
    recordId: data,
    changes: { material_id: who.materialId, technician_id: who.techId, grams, held: have, tech_keeps: r4(have - grams) },
  })
  return done()
}

/**
 * Weighs what a technician has. More than expected = a gain. Less: the
 * manager chooses `rest` = loss (written off now) or unaccounted (flagged).
 */
export async function countAction(formData: FormData): Promise<Result> {
  const { tenantId, userId, admin } = await lead()
  const who = ids(formData)
  if (!who) return { error: 'validation_failed' }
  const grams = parseScaleGrams(formData.get('grams'))
  if (grams == null) return { error: 'material_grams_invalid' }
  const have = await heldGrams(admin, tenantId, who.materialId, who.techId)
  const rest = String(formData.get('rest') ?? '')
  if (grams < have) {
    if (rest !== 'unaccounted' && rest !== 'loss') return { error: 'material_short_choice' }
    if (rest === 'unaccounted') {
      return flagUnaccounted({
        admin, tenantId, userId, materialId: who.materialId, techId: who.techId,
        back: 0, left: grams, held: have, notes: notes(formData),
      })
    }
  }
  const { data, error } = await admin.rpc('repair_material_count', {
    p_tenant_id: tenantId,
    p_material_id: who.materialId,
    p_technician_id: who.techId,
    p_weighed_grams: grams,
    p_notes: notes(formData) ?? '',
    p_actor: userId,
  })
  if (error) return { error: materialErrorToken(error.message) }
  if (data) {
    await logAudit({
      tenantId,
      userId,
      action: 'repair_material_count',
      tableName: 'repair_material_events',
      recordId: data,
      changes: { material_id: who.materialId, technician_id: who.techId, weighed_grams: grams, held: have },
    })
  }
  return done()
}

const RESOLUTIONS = ['found_tech', 'found_shop', 'written_off'] as const

/** Settles an unaccounted shortfall once: found (tech / shop) or written off. */
export async function resolveUnaccountedAction(formData: FormData): Promise<Result> {
  const { tenantId, userId, admin } = await lead()
  const id = String(formData.get('discrepancy_id') ?? '')
  const resolution = String(formData.get('resolution') ?? '')
  if (!UUID.test(id) || !(RESOLUTIONS as readonly string[]).includes(resolution)) {
    return { error: 'validation_failed' }
  }
  const { error } = await admin.rpc('repair_material_resolve', {
    p_tenant_id: tenantId,
    p_discrepancy_id: id,
    p_resolution: resolution,
    p_notes: notes(formData) ?? '',
    p_actor: userId,
  })
  if (error) return { error: materialErrorToken(error.message) }
  await logAudit({
    tenantId,
    userId,
    action: 'repair_material_resolve',
    tableName: 'repair_material_discrepancies',
    recordId: id,
    changes: { resolution, notes: notes(formData) },
  })
  return done()
}
