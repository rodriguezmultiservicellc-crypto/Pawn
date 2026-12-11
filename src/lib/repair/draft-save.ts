import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { logAudit } from '@/lib/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildRepairDraftPayload, quickIntakePayload } from '@/lib/repair/draft-payload'

/**
 * Save (or update) a New repair ticket as a draft (patches/0118) — the only
 * way a repair draft is written. Used by "Continue on another device"; the
 * handoff itself is lib/pawn/draft-handoff with table 'repair_drafts'.
 * Null when the customer is missing or not this shop's. Guard first: the
 * caller passes the client requirePermission returned.
 */
export async function upsertRepairDraft(args: {
  supabase: unknown
  tenantId: string
  userId: string
  formData: FormData
}): Promise<string | null> {
  // Same generic client the pawn draft helper uses (the payload is JSON).
  const db = args.supabase as SupabaseClient
  const { tenantId, userId, formData } = args
  const customerId = String(formData.get('customer_id') ?? '').trim()
  if (!customerId) return null
  const { data: customer } = await db
    .from('customers')
    .select('id')
    .eq('id', customerId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!customer) return null

  const payload = buildRepairDraftPayload(formData)
  const changes = { customer_id: customerId, item_count: payload.line_items.length }
  const draftId = String(formData.get('draft_id') ?? '').trim()

  if (draftId) {
    const { data: updated } = await db
      .from('repair_drafts')
      .update({ customer_id: customerId, payload, updated_by: userId })
      .eq('id', draftId)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle()
    if (updated) {
      await logAudit({ tenantId, userId, action: 'update', tableName: 'repair_drafts', recordId: draftId, changes })
      return draftId
    }
  }

  const { data: inserted } = await db
    .from('repair_drafts')
    .insert({
      tenant_id: tenantId,
      customer_id: customerId,
      payload,
      created_by: userId,
      updated_by: userId,
    })
    .select('id')
    .single()
  const newId = (inserted as { id: string } | null)?.id ?? null
  if (newId) {
    await logAudit({ tenantId, userId, action: 'create', tableName: 'repair_drafts', recordId: newId, changes })
  }
  return newId
}

/**
 * Save a quick intake from a phone (patches/0209) as a repair draft with NO
 * customer: the envelope number and each item's photos (already checked with
 * confirmIntakePhotos by the caller). The computer continues it from
 * Repair > Drafts. Guard first (repairDraftScope with QUICK_INTAKE_KEYS),
 * then written with the SERVICE ROLE: a phone locked to quick intake is no
 * staff to RLS (patches/0228), so its own sign-in cannot write drafts.
 */
export async function insertQuickRepairIntake(args: {
  tenantId: string
  userId: string
  trackingNumber: string
  itemPhotos: string[][]
}): Promise<string | null> {
  const db = createAdminClient()
  const payload = quickIntakePayload(args.trackingNumber, args.itemPhotos)
  const { data: inserted, error } = await db
    .from('repair_drafts')
    .insert({
      tenant_id: args.tenantId,
      customer_id: null,
      payload,
      created_by: args.userId,
      updated_by: args.userId,
    })
    .select('id')
    .single()
  if (error) console.error('[repair.quick] insert', error.message)
  const id = (inserted as { id: string } | null)?.id ?? null
  if (id) {
    await logAudit({
      tenantId: args.tenantId,
      userId: args.userId,
      action: 'create',
      tableName: 'repair_drafts',
      recordId: id,
      changes: {
        quick_intake: true,
        tracking_number: args.trackingNumber,
        item_count: args.itemPhotos.length,
        photo_count: args.itemPhotos.flat().length,
      },
    })
  }
  return id
}
