'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireStaff } from '@/lib/supabase/guards'
import { inventoryItemCreateSchema } from '@/lib/validations/inventory'
import { logAudit } from '@/lib/audit'
import { parseCustomFields } from '@/lib/inventory/custom-fields'
import { placeOnPlan } from '@/lib/floor-plan/model'
import { loadTrayOptions } from '@/lib/floor-plan/server'

export type CreateInventoryItemState = {
  error?: string
  fieldErrors?: Record<string, string>
  /**
   * Echo of the most recent submission. Repopulates the form on
   * validation/insert error so React 19's auto-form-reset doesn't wipe
   * the operator's typed values. Only set when an error is returned.
   */
  values?: Record<string, string>
}

export async function createInventoryItemAction(
  _prev: CreateInventoryItemState,
  formData: FormData,
): Promise<CreateInventoryItemState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { supabase, userId } = await requireStaff(ctx.tenantId)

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
    'source',
    'source_vendor',
    'acquired_at',
    'acquired_cost',
    'hold_until',
    'location',
    'status',
    'notes',
    'staff_memo',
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

  const raw: Record<string, FormDataEntryValue | null> = {}
  const echo: Record<string, string> = {}
  for (const key of FIELDS) {
    const v = formData.get(key)
    raw[key] = v
    echo[key] = typeof v === 'string' ? v : ''
  }

  const customRaw = formData.get('custom_fields')
  echo.custom_fields = typeof customRaw === 'string' ? customRaw : ''
  const custom = parseCustomFields(customRaw)

  const parsed = inventoryItemCreateSchema.safeParse(raw)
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
  // A Shelf / tray that names a floor plan tray puts the piece IN it (patches/0304).
  const place = placeOnPlan(await loadTrayOptions(ctx.tenantId, { strict: true }), v.location, v.shelf_location)

  // The BEFORE INSERT trigger assigns sku + sku_number when sku is null.
  // When sku is provided, we set sku_number to 0 (the trigger does this
  // too, but explicit beats implicit on the TS side since sku_number is
  // NOT NULL).
  const { data, error } = await supabase
    .from('inventory_items')
    .insert({
      tenant_id: ctx.tenantId,
      sku: v.sku ?? '',
      sku_number: 0,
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
      source: v.source,
      source_vendor: v.source_vendor,
      acquired_at: v.acquired_at,
      acquired_cost: v.acquired_cost,
      hold_until: v.hold_until,
      location: place.location,
      status: v.status,
      notes: v.notes,
      staff_memo: v.staff_memo,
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
      created_by: userId,
      updated_by: userId,
    })
    .select('id')
    .single()

  if (error) return { error: error.message, values: echo }
  if (!data?.id) return { error: 'insert returned no id', values: echo }

  await logAudit({
    tenantId: ctx.tenantId,
    userId,
    action: 'create',
    tableName: 'inventory_items',
    recordId: data.id,
    changes: {
      sku: v.sku,
      description: v.description,
      category: v.category,
      source: v.source,
      cost_basis: v.cost_basis,
      consignor_id: v.consignor_id,
      custom_fields: custom.fields,
    },
  })

  revalidatePath('/inventory')

  // Catalog revalidation — only fire when the parent tenant has a slug.
  const { data: tenantRow } = await supabase
    .from('tenants')
    .select('public_slug')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (tenantRow?.public_slug) {
    revalidatePath(`/s/${tenantRow.public_slug}/catalog`)
  }

  redirect(`/inventory/${data.id}?saved=1`)
}
