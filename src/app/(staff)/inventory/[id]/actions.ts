'use server'

import { memoErrorCode } from '@/lib/inventory/memo'
import { voidReasonOptionalAt } from '@/lib/voids/reason-server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission, requireStaff } from '@/lib/supabase/guards'
import {
  INVENTORY_DELETE_REASONS,
  inventoryDeleteBlock,
  inventoryDeleteDbError,
  inventoryRestoreBlock,
  parseDeleteReason,
} from '@/lib/deletes/rules'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import {
  inventoryItemUpdateSchema,
  inventoryStoneSchema,
  ALLOWED_PHOTO_MIME_TYPES,
  MAX_PHOTO_BYTES,
} from '@/lib/validations/inventory'
import {
  INVENTORY_PHOTOS_BUCKET,
  deleteFromBucket,
  inventoryPhotoPath,
  uploadToBucket,
} from '@/lib/supabase/storage'
import { resolveUploadMime } from '@/lib/uploads/mime'
import { prepareUpload } from '@/lib/uploads/convert'
import { logAudit } from '@/lib/audit'
import { parseCustomFields } from '@/lib/inventory/custom-fields'
import { placeOnPlan } from '@/lib/floor-plan/model'
import { loadTrayOptions } from '@/lib/floor-plan/server'

export type UpdateInventoryItemState = {
  error?: string
  fieldErrors?: Record<string, string>
  ok?: boolean
  /**
   * Echo of the most recent submission. Repopulates the form on
   * validation/insert error so React 19's auto-form-reset doesn't wipe
   * the operator's typed values. Only set when an error is returned.
   */
  values?: Record<string, string>
}

async function resolveItemTenant(itemId: string) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')

  const { data: item } = await ctx.supabase
    .from('inventory_items')
    .select('tenant_id')
    .eq('id', itemId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!item) redirect('/inventory')

  const { supabase, userId } = await requireStaff(item.tenant_id)
  return { tenantId: item.tenant_id, supabase, userId }
}

export async function updateInventoryItemAction(
  _prev: UpdateInventoryItemState,
  formData: FormData,
): Promise<UpdateInventoryItemState> {
  const id = (formData.get('id') as string | null)?.trim()
  if (!id) return { error: 'missing id' }

  const { tenantId, supabase, userId } = await resolveItemTenant(id)

  const FIELDS = [
    'sku',
    'description',
    'category',
    'brand',
    'model',
    'serial_number',
    'metal',
    'karat',
    'weight_grams',
    'weight_dwt',
    'condition',
    'coating',
    'finish',
    'jewelry_size',
    'shelf_location',
    'legacy_code',
    'wholesale_price',
    'cost_basis',
    'list_price',
    'sale_price',
    'source',
    'source_vendor',
    'acquired_at',
    'acquired_cost',
    'hold_until',
    'location',
    'status',
    'notes',
    'staff_memo',
    'online_description',
    'tags',
    'tiktok_url',
    'instagram_url',
    'is_hidden_from_catalog',
    'layaway_allowed',
    'consignor_id',
    'consignment_commission_pct',
    'consignment_min_price',
    'consignment_expires_on',
  ] as const

  const raw: Record<string, FormDataEntryValue | null> = { id }
  const echo: Record<string, string> = {}
  for (const key of FIELDS) {
    const v = formData.get(key)
    raw[key] = v
    echo[key] = typeof v === 'string' ? v : ''
  }

  const customRaw = formData.get('custom_fields')
  echo.custom_fields = typeof customRaw === 'string' ? customRaw : ''
  const custom = parseCustomFields(customRaw)

  const parsed = inventoryItemUpdateSchema.safeParse(raw)
  if (!parsed.success || !custom.ok) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.success ? [] : parsed.error.issues) {
      const path = issue.path.join('.')
      if (path) fieldErrors[path] = issue.message
    }
    if (!custom.ok) fieldErrors.custom_fields = custom.error
    return { fieldErrors, values: echo }
  }

  const v = parsed.data

  // Block in-place edits while an item is actively part of a transfer.
  // The transfer accept/reject/cancel flow is the only legitimate way to
  // change ownership/status while status='transferred'. This guard is
  // defense-in-depth — the UI also disables editing.
  const { data: lockCheck } = await supabase
    .from('inventory_items')
    .select('status, source, hold_until')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (lockCheck?.status === 'transferred') {
    return { error: 'item_locked_in_transfer', values: echo }
  }
  // 'used_in_repair' is moved only by adding / removing the repair part
  // (patches/0130 guard); the form can neither set it nor clear it.
  if ((lockCheck?.status === 'used_in_repair') !== (v.status === 'used_in_repair')) {
    return { error: 'item_used_in_repair', values: echo }
  }

  // A bought piece still inside its police hold (Fla. Stat. § 539.001(9)(c))
  // keeps its source, status and hold date whatever the form sent — saved as
  // new stock / available it could be sold inside the hold. The hold ends
  // the day `hold_until` arrives in the SHOP's timezone, as the release job
  // reads it.
  let buyHold: { source: typeof v.source; status: typeof v.status; hold_until: string } | null =
    null
  if (lockCheck?.source === 'bought' && lockCheck.hold_until) {
    const rules = await loadTenantRules(supabase, tenantId)
    if (lockCheck.hold_until > todayInTimezone(rules.timezone)) {
      buyHold = {
        source: lockCheck.source,
        status: lockCheck.status,
        hold_until: lockCheck.hold_until,
      }
    }
  }
  const source = buyHold ? buyHold.source : v.source
  const status = buyHold ? buyHold.status : v.status
  const holdUntil = buyHold ? buyHold.hold_until : v.hold_until
  // A Shelf / tray that names a floor plan tray puts the piece IN it (patches/0304).
  const place = placeOnPlan(await loadTrayOptions(tenantId, { strict: true }), v.location, v.shelf_location)

  const { error } = await supabase
    .from('inventory_items')
    .update({
      // sku is read-only on edit (already set by trigger or explicit on create)
      description: v.description,
      category: v.category,
      brand: v.brand,
      model: v.model,
      serial_number: v.serial_number,
      metal: v.metal ?? null,
      karat: v.karat,
      weight_grams: v.weight_grams,
      weight_dwt: v.weight_dwt,
      condition: v.condition,
      coating: v.coating,
      finish: v.finish,
      jewelry_size: v.jewelry_size,
      shelf_location: place.shelf,
      legacy_code: v.legacy_code,
      wholesale_price: v.wholesale_price,
      cost_basis: v.cost_basis,
      list_price: v.list_price,
      sale_price: v.sale_price,
      source,
      source_vendor: v.source_vendor,
      acquired_at: v.acquired_at,
      acquired_cost: v.acquired_cost,
      hold_until: holdUntil,
      location: place.location,
      status,
      // If status flipped to sold and no sold_at yet, stamp it.
      sold_at:
        status === 'sold'
          ? (formData.get('__current_sold_at') as string | null) ||
            new Date().toISOString()
          : null,
      notes: v.notes,
      staff_memo: v.staff_memo,
      online_description: v.online_description ?? null,
      tags: v.tags,
      tiktok_url: v.tiktok_url,
      instagram_url: v.instagram_url,
      is_hidden_from_catalog: v.is_hidden_from_catalog,
      layaway_allowed: v.layaway_allowed,
      consignor_id: v.consignor_id,
      consignment_commission_pct: v.consignment_commission_pct,
      consignment_min_price: v.consignment_min_price,
      consignment_expires_on: v.consignment_expires_on,
      custom_fields: custom.fields,
      updated_by: userId,
    })
    .eq('id', id)
    .eq('tenant_id', tenantId)

  if (error) {
    // A memo piece (patches/0325): its cost / status change only on the Memo card.
    const memo = memoErrorCode(error.message)
    return { error: memo !== 'failed' ? `memo:${memo}` : error.message, values: echo }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'inventory_items',
    recordId: id,
    changes: {
      description: v.description,
      status,
      location: place.location,
      list_price: v.list_price,
      sale_price: v.sale_price,
      custom_fields: custom.fields,
    },
  })

  revalidatePath(`/inventory/${id}`)
  revalidatePath('/inventory')

  // Catalog revalidation — only fire when the parent tenant has a slug
  // (cheap indexed lookup; gated to avoid pointless revalidation when
  // the tenant has no public surface at all).
  const { data: tenantRow } = await supabase
    .from('tenants')
    .select('public_slug')
    .eq('id', tenantId)
    .maybeSingle()
  if (tenantRow?.public_slug) {
    // SKU is read-only on edit so it lives on the existing row, not in v.
    const { data: skuRow } = await supabase
      .from('inventory_items')
      .select('sku')
      .eq('id', id)
      .maybeSingle()
    revalidatePath(`/s/${tenantRow.public_slug}/catalog`)
    if (skuRow?.sku) {
      revalidatePath(`/s/${tenantRow.public_slug}/catalog/${skuRow.sku}`)
    }
  }

  return { ok: true }
}

export type DeleteInventoryItemState = { error?: string }

/**
 * Soft delete with a reason (patches/0159). Owner / chain_admin / manager.
 * Refuses a piece that is part of a deal or still in its buy hold
 * (`inventoryDeleteBlock`); the database refuses the same, buy hold aside.
 * The audit row keeps what the piece was. Restore from the list's Deleted
 * filter.
 */
export async function deleteInventoryItemAction(
  _prev: DeleteInventoryItemState,
  formData: FormData,
): Promise<DeleteInventoryItemState> {
  const id = (formData.get('id') as string | null)?.trim()
  if (!id) return { error: 'missing_id' }

  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: owner } = await ctx.supabase
    .from('inventory_items')
    .select('tenant_id')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  if (!owner) return { error: 'not_found' }
  const tenantId = owner.tenant_id
  const { supabase, userId } = await requirePermission(tenantId, 'inventory.delete')

  const parsed = parseDeleteReason(
    INVENTORY_DELETE_REASONS,
    formData.get('reason'),
    formData.get('note'),
    await voidReasonOptionalAt(tenantId),
  )
  if (!parsed.ok) return { error: parsed.error }

  const { data: item } = await supabase
    .from('inventory_items')
    .select(
      'sku, description, status, source, hold_until, reserved_order_id, consignor_id, memo_id, cost_basis, list_price, is_firearm',
    )
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!item) return { error: 'not_found' }

  const { data: layawayLines } = await supabase
    .from('sale_items')
    .select('sale_id, layaways!inner(status)')
    .eq('inventory_item_id', id)
    .is('deleted_at', null)
    .eq('layaways.status', 'active')
    .is('layaways.deleted_at', null)
    .limit(1)

  const rules = await loadTenantRules(supabase, tenantId)
  const block = inventoryDeleteBlock(
    { ...item, onLayaway: (layawayLines ?? []).length > 0 },
    todayInTimezone(rules.timezone),
  )
  if (block) return { error: `blocked:${block}` }

  const { error } = await supabase
    .from('inventory_items')
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: userId,
      deleted_reason: parsed.reason,
      updated_by: userId,
    })
    .eq('id', id)
    .eq('tenant_id', tenantId)
  if (error) {
    const dbBlock = inventoryDeleteDbError(error.message)
    return { error: dbBlock ? `blocked:${dbBlock}` : error.message }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'soft_delete',
    tableName: 'inventory_items',
    recordId: id,
    changes: { reason: parsed.reason, note: parsed.note, item },
  })

  revalidatePath('/inventory')
  redirect('/inventory')
}

export type RestoreInventoryItemState = { ok?: boolean; error?: string }

/** Bring a deleted piece back (not a firearm — the gun log decides). */
export async function restoreInventoryItemAction(
  _prev: RestoreInventoryItemState,
  formData: FormData,
): Promise<RestoreInventoryItemState> {
  const id = (formData.get('id') as string | null)?.trim()
  if (!id) return { error: 'missing_id' }

  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { supabase, userId } = await requirePermission(ctx.tenantId, 'inventory.delete')

  const { data: item } = await supabase
    .from('inventory_items')
    .select('id, sku, is_firearm, deleted_reason')
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
    .not('deleted_at', 'is', null)
    .maybeSingle()
  if (!item) return { error: 'not_found' }
  const block = inventoryRestoreBlock(item)
  if (block) return { error: `restore_blocked:${block}` }

  const { error } = await supabase
    .from('inventory_items')
    .update({ deleted_at: null, updated_by: userId })
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
  if (error) {
    return {
      error: error.message.includes('inventory_restore_firearm')
        ? 'restore_blocked:firearm'
        : error.message.includes('inventory_restore_receipt_voided')
          ? 'restore_blocked:receipt_voided'
          : error.message,
    }
  }

  await logAudit({
    tenantId: ctx.tenantId,
    userId,
    action: 'restore',
    tableName: 'inventory_items',
    recordId: id,
    changes: { sku: item.sku, was_deleted_for: item.deleted_reason },
  })

  revalidatePath('/inventory')
  revalidatePath(`/inventory/${id}`)
  return { ok: true }
}

// ── Photos ──────────────────────────────────────────────────────────────

export async function uploadInventoryPhotoAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const itemId = (formData.get('item_id') as string | null)?.trim()
  if (!itemId) return { error: 'missing item_id' }

  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return { error: 'no_file' }
  if (file.size > MAX_PHOTO_BYTES) return { error: 'too_large' }
  const mime = resolveUploadMime(file)
  if (!ALLOWED_PHOTO_MIME_TYPES.includes(mime as never)) {
    return { error: 'mime_not_allowed' }
  }

  const { tenantId, supabase, userId } = await resolveItemTenant(itemId)

  // Determine next position. RLS gates the read.
  const { data: existing } = await supabase
    .from('inventory_item_photos')
    .select('position, is_primary')
    .eq('item_id', itemId)
    .is('deleted_at', null)
    .order('position', { ascending: false })
    .limit(1)

  const nextPosition = (existing?.[0]?.position ?? -1) + 1
  const isFirst = !existing || existing.length === 0

  const up = await prepareUpload(file, mime)

  const path = inventoryPhotoPath({
    tenantId,
    itemId,
    mimeType: up.mime,
    filename: up.filename,
  })

  await uploadToBucket({
    bucket: INVENTORY_PHOTOS_BUCKET,
    path,
    body: up.body,
    contentType: up.mime,
  })

  const { data: photoRow, error } = await supabase
    .from('inventory_item_photos')
    .insert({
      tenant_id: tenantId,
      item_id: itemId,
      storage_path: path,
      mime_type: up.mime,
      byte_size: file.size,
      position: nextPosition,
      is_primary: isFirst, // first uploaded photo becomes primary by default
      created_by: userId,
    })
    .select('id')
    .single()

  if (error) {
    await deleteFromBucket({ bucket: INVENTORY_PHOTOS_BUCKET, path }).catch(
      () => {},
    )
    return { error: error.message }
  }

  if (photoRow?.id) {
    await logAudit({
      tenantId,
      userId,
      action: 'photo_upload',
      tableName: 'inventory_item_photos',
      recordId: photoRow.id,
      changes: { item_id: itemId, mime_type: up.mime, position: nextPosition },
    })
  }

  revalidatePath(`/inventory/${itemId}`)
  return {}
}

export async function makePhotoPrimaryAction(
  formData: FormData,
): Promise<void> {
  const photoId = (formData.get('photo_id') as string | null)?.trim()
  const itemId = (formData.get('item_id') as string | null)?.trim()
  if (!photoId || !itemId) return

  const { tenantId, supabase, userId } = await resolveItemTenant(itemId)

  // The BEFORE TRIGGER on inventory_item_photos.is_primary demotes other
  // primaries; we just set this one TRUE.
  const { error } = await supabase
    .from('inventory_item_photos')
    .update({ is_primary: true })
    .eq('id', photoId)
    .eq('item_id', itemId)
    .eq('tenant_id', tenantId)
  if (error) {
    // Nothing changed: no audit row for a change that was not made.
    console.error('[inventory.photo] set main failed', photoId, error.message)
    return
  }

  await logAudit({
    tenantId,
    userId,
    action: 'photo_set_primary',
    tableName: 'inventory_item_photos',
    recordId: photoId,
    changes: { item_id: itemId },
  })

  revalidatePath(`/inventory/${itemId}`)
}

export async function deleteInventoryPhotoAction(
  formData: FormData,
): Promise<void> {
  const photoId = (formData.get('photo_id') as string | null)?.trim()
  const itemId = (formData.get('item_id') as string | null)?.trim()
  if (!photoId || !itemId) return

  const { tenantId, supabase, userId } = await resolveItemTenant(itemId)

  const { data: photo } = await supabase
    .from('inventory_item_photos')
    .select('storage_path, is_primary')
    .eq('id', photoId)
    .eq('item_id', itemId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!photo) return

  const { error: removeErr } = await supabase
    .from('inventory_item_photos')
    .update({ deleted_at: new Date().toISOString(), is_primary: false })
    .eq('id', photoId)
    .eq('tenant_id', tenantId)
  if (removeErr) {
    // The photo is still on the piece: keep its file, promote nothing,
    // write no audit row.
    console.error('[inventory.photo] remove failed', photoId, removeErr.message)
    return
  }

  await deletePhotoFileIfUnused(supabase, tenantId, photo.storage_path)

  // If we just deleted the primary, promote the next-positioned photo.
  if (photo.is_primary) {
    const { data: next } = await supabase
      .from('inventory_item_photos')
      .select('id')
      .eq('item_id', itemId)
      .is('deleted_at', null)
      .order('position', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (next?.id) {
      await supabase
        .from('inventory_item_photos')
        .update({ is_primary: true })
        .eq('id', next.id)
    }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'photo_delete',
    tableName: 'inventory_item_photos',
    recordId: photoId,
    changes: { item_id: itemId },
  })

  revalidatePath(`/inventory/${itemId}`)
}

/**
 * Puts a new photo in the place of an old one: same position, and the main
 * photo if the old one was. The new row goes in first (the one-primary
 * trigger demotes the old one), then the old row is soft-deleted.
 */
export async function replaceInventoryPhotoAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const photoId = (formData.get('photo_id') as string | null)?.trim()
  const itemId = (formData.get('item_id') as string | null)?.trim()
  if (!photoId || !itemId) return { error: 'missing item_id' }

  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return { error: 'no_file' }
  if (file.size > MAX_PHOTO_BYTES) return { error: 'too_large' }
  const mime = resolveUploadMime(file)
  if (!ALLOWED_PHOTO_MIME_TYPES.includes(mime as never)) {
    return { error: 'mime_not_allowed' }
  }

  const { tenantId, supabase, userId } = await resolveItemTenant(itemId)

  const { data: old } = await supabase
    .from('inventory_item_photos')
    .select('storage_path, position, is_primary, caption')
    .eq('id', photoId)
    .eq('item_id', itemId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!old) return { error: 'not_found' }

  const up = await prepareUpload(file, mime)
  const path = inventoryPhotoPath({
    tenantId,
    itemId,
    mimeType: up.mime,
    filename: up.filename,
  })
  await uploadToBucket({
    bucket: INVENTORY_PHOTOS_BUCKET,
    path,
    body: up.body,
    contentType: up.mime,
  })

  const { data: photoRow, error } = await supabase
    .from('inventory_item_photos')
    .insert({
      tenant_id: tenantId,
      item_id: itemId,
      storage_path: path,
      mime_type: up.mime,
      byte_size: file.size,
      position: old.position,
      is_primary: old.is_primary,
      caption: old.caption,
      created_by: userId,
    })
    .select('id')
    .single()
  if (error || !photoRow) {
    await deleteFromBucket({ bucket: INVENTORY_PHOTOS_BUCKET, path }).catch(() => {})
    return { error: error?.message ?? 'insert_failed' }
  }

  const { error: retireErr } = await supabase
    .from('inventory_item_photos')
    .update({ deleted_at: new Date().toISOString(), is_primary: false })
    .eq('id', photoId)
    .eq('tenant_id', tenantId)
  if (retireErr) {
    // The new photo is on the piece but the old one is too: say so (its
    // file stays — the row still shows it) so the clerk removes it by hand.
    console.error('[inventory.photo] old photo not retired', photoId, retireErr.message)
    revalidatePath(`/inventory/${itemId}`)
    return { error: retireErr.message }
  }

  await deletePhotoFileIfUnused(supabase, tenantId, old.storage_path)

  await logAudit({
    tenantId,
    userId,
    action: 'photo_replace',
    tableName: 'inventory_item_photos',
    recordId: photoRow.id,
    changes: { item_id: itemId, replaces_photo_id: photoId, position: old.position },
  })

  revalidatePath(`/inventory/${itemId}`)
  return {}
}

/**
 * Removes a photo's file from Storage only when nothing else still shows
 * it. A forfeited item's photos ARE its pawn ticket's collateral photos
 * (the forfeit re-links the same paths), so deleting the file would break
 * the photo on the ticket too.
 */
async function deletePhotoFileIfUnused(
  supabase: Awaited<ReturnType<typeof resolveItemTenant>>['supabase'],
  tenantId: string,
  path: string,
): Promise<void> {
  const [photos, mainOnTicket, extraOnTicket] = await Promise.all([
    supabase
      .from('inventory_item_photos')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('storage_path', path)
      .is('deleted_at', null),
    supabase
      .from('loan_collateral_items')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('photo_path', path),
    supabase
      .from('loan_collateral_items')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .contains('extra_photo_paths', [path]),
  ])
  // A failed check keeps the file: an orphan file is harmless, a missing
  // one is a broken photo.
  const checks = [photos, mainOnTicket, extraOnTicket]
  if (checks.some((r) => r.error || (r.count ?? 0) > 0)) return
  await deleteFromBucket({ bucket: INVENTORY_PHOTOS_BUCKET, path }).catch(() => {})
}

// ── Stones ──────────────────────────────────────────────────────────────

const STONE_FORM_KEYS = [
  'count',
  'stone_type',
  'cut',
  'carat',
  'is_total_carat',
  'color',
  'clarity',
  'certificate',
  'certificate_lab',
  'certificate_details',
  'position',
  'notes',
] as const

function parseStoneForm(formData: FormData) {
  const raw: Record<string, FormDataEntryValue | null> = {}
  for (const key of STONE_FORM_KEYS) raw[key] = formData.get(key)
  // An unticked checkbox is absent, and z.coerce.boolean(null) is false.
  return inventoryStoneSchema.safeParse(raw)
}

export async function addInventoryStoneAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const itemId = (formData.get('item_id') as string | null)?.trim()
  if (!itemId) return { error: 'missing item_id' }

  const parsed = parseStoneForm(formData)
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { tenantId, supabase, userId } = await resolveItemTenant(itemId)

  // Compute next position if not provided.
  let position = v.position
  if (!position || position === 0) {
    const { data } = await supabase
      .from('inventory_item_stones')
      .select('position')
      .eq('item_id', itemId)
      .is('deleted_at', null)
      .order('position', { ascending: false })
      .limit(1)
    position = (data?.[0]?.position ?? -1) + 1
  }

  const { data: stoneRow, error } = await supabase
    .from('inventory_item_stones')
    .insert({
      tenant_id: tenantId,
      item_id: itemId,
      count: v.count,
      stone_type: v.stone_type,
      cut: v.cut,
      carat: v.carat,
      is_total_carat: v.is_total_carat,
      color: v.color,
      clarity: v.clarity,
      certificate: v.certificate,
      certificate_lab: v.certificate_lab,
      certificate_details: v.certificate_details,
      position,
      notes: v.notes,
    })
    .select('id')
    .single()

  if (error) return { error: error.message }

  if (stoneRow?.id) {
    await logAudit({
      tenantId,
      userId,
      action: 'stone_add',
      tableName: 'inventory_item_stones',
      recordId: stoneRow.id,
      changes: {
        item_id: itemId,
        count: v.count,
        stone_type: v.stone_type,
        carat: v.carat,
        certificate: v.certificate,
        certificate_lab: v.certificate_lab,
      },
    })
  }

  revalidatePath(`/inventory/${itemId}`)
  return {}
}

const STONE_EDIT_COLUMNS =
  'count, stone_type, cut, carat, is_total_carat, color, clarity, certificate, certificate_lab, certificate_details, notes' as const

/**
 * Changes one stone of a piece (patches/0285: mostly to add its grading
 * certificate after the fact). Same people as adding a stone. The audit row
 * keeps what the stone was and what it became.
 */
export async function updateInventoryStoneAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const itemId = (formData.get('item_id') as string | null)?.trim()
  const stoneId = (formData.get('stone_id') as string | null)?.trim()
  if (!itemId || !stoneId) return { error: 'missing id' }

  const parsed = parseStoneForm(formData)
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { tenantId, supabase, userId } = await resolveItemTenant(itemId)

  const { data: before, error: readErr } = await supabase
    .from('inventory_item_stones')
    .select(STONE_EDIT_COLUMNS)
    .eq('id', stoneId)
    .eq('item_id', itemId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (readErr) return { error: readErr.message }
  if (!before) return { error: 'stone_not_found' }

  const after = {
    count: v.count,
    stone_type: v.stone_type,
    cut: v.cut,
    carat: v.carat,
    is_total_carat: v.is_total_carat,
    color: v.color,
    clarity: v.clarity,
    certificate: v.certificate,
    certificate_lab: v.certificate_lab,
    certificate_details: v.certificate_details,
    notes: v.notes,
  }
  const { data: saved, error } = await supabase
    .from('inventory_item_stones')
    .update(after)
    .eq('id', stoneId)
    .eq('item_id', itemId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .select('id')
  if (error) return { error: error.message }
  if (!saved || saved.length === 0) return { error: 'stone_not_found' }

  await logAudit({
    tenantId,
    userId,
    action: 'stone_update',
    tableName: 'inventory_item_stones',
    recordId: stoneId,
    changes: { item_id: itemId, old: before, new: after },
  })

  revalidatePath(`/inventory/${itemId}`)
  return {}
}

export async function deleteInventoryStoneAction(
  formData: FormData,
): Promise<void> {
  const stoneId = (formData.get('stone_id') as string | null)?.trim()
  const itemId = (formData.get('item_id') as string | null)?.trim()
  if (!stoneId || !itemId) return

  const { tenantId, supabase, userId } = await resolveItemTenant(itemId)

  const { error } = await supabase
    .from('inventory_item_stones')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', stoneId)
    .eq('item_id', itemId)
    .eq('tenant_id', tenantId)
  if (error) {
    // The stone is still on the piece: no audit row for a removal that
    // did not happen.
    console.error('[inventory.stone] remove failed', stoneId, error.message)
    return
  }

  await logAudit({
    tenantId,
    userId,
    action: 'stone_delete',
    tableName: 'inventory_item_stones',
    recordId: stoneId,
    changes: { item_id: itemId },
  })

  revalidatePath(`/inventory/${itemId}`)
}

/**
 * Puts the item's photos in the order given (drag on the item page). The
 * first one becomes the main photo — the BEFORE trigger on is_primary
 * demotes the old one. The list must be exactly the item's live photos.
 */
export async function reorderInventoryPhotosAction(
  itemId: string,
  photoIds: string[],
): Promise<{ error?: string }> {
  if (!itemId || !Array.isArray(photoIds) || photoIds.length === 0) {
    return { error: 'bad_request' }
  }
  const { tenantId, supabase, userId } = await resolveItemTenant(itemId)

  const { data: current, error: readErr } = await supabase
    .from('inventory_item_photos')
    .select('id')
    .eq('item_id', itemId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  if (readErr) return { error: readErr.message }
  const have = new Set((current ?? []).map((p) => p.id))
  if (
    have.size !== photoIds.length ||
    new Set(photoIds).size !== photoIds.length ||
    photoIds.some((id) => !have.has(id))
  ) {
    return { error: 'photos_changed' }
  }

  for (const [position, id] of photoIds.entries()) {
    const { error } = await supabase
      .from('inventory_item_photos')
      .update(position === 0 ? { position, is_primary: true } : { position })
      .eq('id', id)
      .eq('item_id', itemId)
      .eq('tenant_id', tenantId)
    if (error) return { error: error.message }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'photo_reorder',
    tableName: 'inventory_item_photos',
    recordId: photoIds[0],
    changes: { item_id: itemId, order: photoIds },
  })

  revalidatePath(`/inventory/${itemId}`)
  return {}
}
