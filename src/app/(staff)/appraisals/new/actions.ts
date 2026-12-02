'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import {
  ALLOWED_APPRAISAL_PHOTO_MIME_TYPES,
  MAX_APPRAISAL_PHOTO_BYTES,
  appraisalCreateSchema,
} from '@/lib/validations/appraisal'
import {
  APPRAISAL_PHOTOS_BUCKET,
  deleteFromBucket,
  uploadToBucket,
} from '@/lib/supabase/storage'
import { extensionForUpload as pickExt, resolveUploadMime } from '@/lib/uploads/mime'
import { prepareUpload } from '@/lib/uploads/convert'
import { logAudit } from '@/lib/audit'
import type { TenantRole } from '@/types/database-aliases'

export type CreateAppraisalState = {
  error?: string
  fieldErrors?: Record<string, string>
}

const STAFF_APPRAISAL_ROLES: ReadonlyArray<TenantRole> = [
  'owner',
  'manager',
  'pawn_clerk',
  'repair_tech',
  'appraiser',
  'chain_admin',
]

function newUuid(): string {
  return crypto.randomUUID()
}

/** Pull `stone_<n>_<field>` style entries out of FormData. */
function readStoneRows(fd: FormData) {
  const countRaw = fd.get('stone_count')
  const count = Math.max(
    0,
    Math.min(50, parseInt(String(countRaw ?? '0'), 10) || 0),
  )
  const rows: Array<Record<string, FormDataEntryValue | null>> = []
  for (let i = 0; i < count; i++) {
    rows.push({
      position: fd.get(`stone_${i}_position`) ?? String(i + 1),
      count: fd.get(`stone_${i}_count`),
      type: fd.get(`stone_${i}_type`),
      cut: fd.get(`stone_${i}_cut`),
      est_carat: fd.get(`stone_${i}_est_carat`),
      color: fd.get(`stone_${i}_color`),
      clarity: fd.get(`stone_${i}_clarity`),
      certified: fd.get(`stone_${i}_certified`) ?? 'false',
      cert_lab: fd.get(`stone_${i}_cert_lab`),
      cert_number: fd.get(`stone_${i}_cert_number`),
      notes: fd.get(`stone_${i}_notes`),
    })
  }
  return rows.filter(
    (r) =>
      (typeof r.type === 'string' && r.type.trim().length > 0) ||
      (typeof r.cut === 'string' && r.cut.trim().length > 0) ||
      (typeof r.est_carat === 'string' && r.est_carat.trim().length > 0),
  )
}

export async function createAppraisalAction(
  _prev: CreateAppraisalState,
  formData: FormData,
): Promise<CreateAppraisalState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { supabase, userId } = await requireRoleInTenant(
    ctx.tenantId,
    STAFF_APPRAISAL_ROLES,
  )
  const tenantId = ctx.tenantId

  const stoneRows = readStoneRows(formData)

  const parsed = appraisalCreateSchema.safeParse({
    customer_id: formData.get('customer_id'),
    inventory_item_id: formData.get('inventory_item_id'),
    item_description: formData.get('item_description'),
    metal_type: formData.get('metal_type'),
    karat: formData.get('karat'),
    weight_grams: formData.get('weight_grams'),
    purpose: formData.get('purpose'),
    appraised_value: formData.get('appraised_value'),
    replacement_value: formData.get('replacement_value'),
    valuation_method: formData.get('valuation_method'),
    notes: formData.get('notes'),
    valid_from: formData.get('valid_from'),
    valid_until: formData.get('valid_until'),
    stones: stoneRows,
  })

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.')
      if (path) fieldErrors[path] = issue.message
    }
    return { fieldErrors, error: 'validation_failed' }
  }

  const v = parsed.data

  // Defense-in-depth: confirm customer (if provided) is in this tenant.
  if (v.customer_id) {
    const { data: customer } = await supabase
      .from('customers')
      .select('id')
      .eq('id', v.customer_id)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .maybeSingle()
    if (!customer) return { error: 'not_found' }
  }
  if (v.inventory_item_id) {
    const { data: inv } = await supabase
      .from('inventory_items')
      .select('id')
      .eq('id', v.inventory_item_id)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .maybeSingle()
    if (!inv) return { error: 'not_found' }
  }

  // 1. Insert the appraisal. Trigger assigns appraisal_number.
  const { data: appraisal, error: aErr } = await supabase
    .from('appraisals')
    .insert({
      tenant_id: tenantId,
      customer_id: v.customer_id,
      inventory_item_id: v.inventory_item_id,
      item_description: v.item_description,
      metal_type: v.metal_type,
      karat: v.karat,
      weight_grams: v.weight_grams,
      purpose: v.purpose,
      appraised_value: v.appraised_value,
      replacement_value: v.replacement_value,
      valuation_method: v.valuation_method,
      notes: v.notes,
      valid_from: v.valid_from,
      valid_until: v.valid_until,
      appraiser_user_id: userId,
      status: 'draft',
      created_by: userId,
      updated_by: userId,
    })
    .select('id, appraisal_number')
    .single()
  if (aErr || !appraisal) return { error: aErr?.message ?? 'insert_failed' }
  const appraisalId = appraisal.id

  // 2. Insert stones.
  if (v.stones && v.stones.length > 0) {
    const rows = v.stones.map((s, idx) => ({
      appraisal_id: appraisalId,
      tenant_id: tenantId,
      position: s.position ?? idx + 1,
      count: s.count,
      type: s.type,
      cut: s.cut,
      est_carat: s.est_carat,
      color: s.color,
      clarity: s.clarity,
      certified: s.certified,
      cert_lab: s.cert_lab,
      cert_number: s.cert_number,
      notes: s.notes,
    }))
    const { error: stonesErr } = await supabase.from('appraisal_stones').insert(rows)
    if (stonesErr) {
      // An appraisal saved without the stones typed for it would look
      // complete. Take the draft made a moment ago back out (soft delete)
      // and say so, so the form can be sent again without leaving a twin.
      console.error('[appraisal.create] stones insert failed', stonesErr.message)
      const { error: undoErr } = await supabase
        .from('appraisals')
        .update({ deleted_at: new Date().toISOString(), updated_by: userId })
        .eq('id', appraisalId)
        .eq('tenant_id', tenantId)
      if (undoErr) {
        console.error('[appraisal.create] draft not removed', appraisalId, undoErr.message)
      }
      return { error: 'insert_failed' }
    }
  }

  // 3. Upload photos (multiple under 'photo_files'). First photo becomes
  //    the primary 'front' shot if no kind hint is given.
  const photoFiles = formData
    .getAll('photo_files')
    .filter((f): f is File => f instanceof File && f.size > 0)
  let photoCount = 0
  for (let i = 0; i < photoFiles.length; i++) {
    const f = photoFiles[i]
    if (f.size > MAX_APPRAISAL_PHOTO_BYTES) continue
    const mime = resolveUploadMime(f)
    if (!ALLOWED_APPRAISAL_PHOTO_MIME_TYPES.includes(mime as never)) continue
    const up = await prepareUpload(f, mime)
    const ext = pickExt(up.mime, up.filename)
    const kind = i === 0 ? 'front' : 'detail'
    const path = `${tenantId}/${appraisalId}/${kind}/${newUuid()}.${ext}`
    try {
      await uploadToBucket({
        bucket: APPRAISAL_PHOTOS_BUCKET,
        path,
        body: up.body,
        contentType: up.mime,
      })
      const { error: photoErr } = await supabase.from('appraisal_photos').insert({
        appraisal_id: appraisalId,
        tenant_id: tenantId,
        storage_path: path,
        kind,
        position: i,
        created_by: userId,
      })
      if (photoErr) {
        // Not on the appraisal: don't count it, and don't leave its file.
        console.error('[appraisal.create] photo row insert failed', photoErr.message)
        await deleteFromBucket({ bucket: APPRAISAL_PHOTOS_BUCKET, path }).catch(() => {})
        continue
      }
      photoCount++
    } catch (err) {
      console.error('[appraisal.create] photo upload failed', err)
    }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'appraisal_create',
    tableName: 'appraisals',
    recordId: appraisalId,
    changes: {
      appraisal_number: appraisal.appraisal_number,
      purpose: v.purpose,
      customer_id: v.customer_id,
      inventory_item_id: v.inventory_item_id,
      appraised_value: v.appraised_value,
      stones_count: v.stones?.length ?? 0,
      photos_count: photoCount,
    },
  })

  revalidatePath('/appraisals')
  redirect(`/appraisals/${appraisalId}`)
}
