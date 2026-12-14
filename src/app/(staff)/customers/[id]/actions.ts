'use server'

import { voidReasonOptionalAt } from '@/lib/voids/reason-server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireStaff } from '@/lib/supabase/guards'
import {
  banCustomerSchema,
  customerCreateSchema,
  ALLOWED_DOCUMENT_MIME_TYPES,
  MAX_DOCUMENT_BYTES,
  customerDocumentUploadSchema,
} from '@/lib/validations/customer'
import {
  CUSTOMER_DOCUMENTS_BUCKET,
  customerDocumentPath,
  customerPhotoPath,
  deleteFromBucket,
  uploadToBucket,
} from '@/lib/supabase/storage'
import { resolveUploadMime } from '@/lib/uploads/mime'
import { prepareUpload } from '@/lib/uploads/convert'
import { logAudit } from '@/lib/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  canDeleteCustomer,
  decideDocumentDelete,
} from '@/lib/compliance/retention'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { recordManualAdjust, resetReferralCode } from '@/lib/loyalty/events'
import { requirePermission } from '@/lib/supabase/guards'
import type { PermissionKey } from '@/lib/permissions/catalog'
import {
  CUSTOMER_DELETE_REASONS,
  customerRestoreBlock,
  parseDeleteReason,
} from '@/lib/deletes/rules'

export type UpdateCustomerState = {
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

/**
 * Look up a customer's tenant via the user-scoped client (RLS gates the
 * read), then verify staff role (or one permission) at that tenant.
 * Returns the resolved tenantId or redirects.
 */
async function resolveCustomerTenant(
  customerId: string,
  /** Narrow the gate to this permission (patches/0191). Omit for any staff role. */
  permission?: PermissionKey,
) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')

  const { data: customer } = await ctx.supabase
    .from('customers')
    .select('tenant_id')
    .eq('id', customerId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!customer) redirect('/customers')

  // Both check direct membership + chain-admin parent.
  const { supabase, userId } = permission
    ? await requirePermission(customer.tenant_id, permission)
    : await requireStaff(customer.tenant_id)
  return { tenantId: customer.tenant_id, supabase, userId }
}

export async function updateCustomerAction(
  _prev: UpdateCustomerState,
  formData: FormData,
): Promise<UpdateCustomerState> {
  const id = (formData.get('id') as string | null)?.trim()
  if (!id) return { error: 'missing id' }

  const { tenantId, supabase, userId } = await resolveCustomerTenant(id)

  const FIELDS = [
    'first_name',
    'last_name',
    'middle_name',
    'date_of_birth',
    'phone',
    'phone_alt',
    'email',
    'address1',
    'address2',
    'city',
    'state',
    'zip',
    'country',
    'id_type',
    'id_number',
    'id_state',
    'id_country',
    'id_expiry',
    'comm_preference',
    'language',
    'marketing_opt_in',
    'height_inches',
    'weight_lbs',
    'sex',
    'hair_color',
    'eye_color',
    'race',
    'identifying_marks',
    'place_of_employment',
    'notes',
    'tags',
  ] as const

  const raw: Record<string, FormDataEntryValue | null> = {}
  const echo: Record<string, string> = {}
  for (const key of FIELDS) {
    const v = formData.get(key)
    raw[key] = v
    echo[key] = typeof v === 'string' ? v : ''
  }

  // Banned-list fields are NOT in the update schema — they're managed
  // exclusively by banCustomerAction below. The form doesn't render them,
  // so we use the create schema for the regular update path.
  const parsed = customerCreateSchema.safeParse(raw)
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.')
      if (path) fieldErrors[path] = issue.message
    }
    return { fieldErrors, values: echo }
  }

  const v = parsed.data

  const { error } = await supabase
    .from('customers')
    .update({
      first_name: v.first_name,
      last_name: v.last_name,
      middle_name: v.middle_name,
      date_of_birth: v.date_of_birth,
      phone: v.phone,
      phone_alt: v.phone_alt,
      email: v.email,
      address1: v.address1,
      address2: v.address2,
      city: v.city,
      state: v.state,
      zip: v.zip,
      country: v.country,
      id_type: v.id_type ?? null,
      id_number: v.id_number,
      id_state: v.id_state,
      id_country: v.id_country,
      id_expiry: v.id_expiry,
      comm_preference: v.comm_preference,
      language: v.language,
      marketing_opt_in: v.marketing_opt_in,
      height_inches: v.height_inches,
      weight_lbs: v.weight_lbs,
      sex: v.sex,
      hair_color: v.hair_color,
      eye_color: v.eye_color,
      race: v.race,
      identifying_marks: v.identifying_marks,
      place_of_employment: v.place_of_employment,
      notes: v.notes,
      tags: v.tags,
      updated_by: userId,
    })
    .eq('id', id)
    .eq('tenant_id', tenantId)

  if (error) return { error: error.message, values: echo }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'customers',
    recordId: id,
    changes: {
      first_name: v.first_name,
      last_name: v.last_name,
      phone: v.phone,
      email: v.email,
    },
  })

  revalidatePath(`/customers/${id}`)
  revalidatePath('/customers')
  return { ok: true }
}

/**
 * A renewed license, scanned at the counter, replaces the one on file: the
 * new number and expiry (and issuing state when it reads as one). Only the
 * ID fields — the clerk edits anything else on the customer page. The old
 * number stays in the audit row.
 */
export async function updateIdFromScanAction(input: {
  customerId: string
  licenseNumber: string
  /** YYYY-MM-DD, or ''. */
  expiry: string
  state: string
}): Promise<{ ok: true } | { error: string }> {
  const number = input.licenseNumber.trim().toUpperCase()
  if (!input.customerId || !/^[A-Z0-9-]{4,30}$/.test(number)) {
    return { error: 'invalid_license' }
  }
  const { tenantId, supabase, userId } = await resolveCustomerTenant(input.customerId)

  const { data: before } = await supabase
    .from('customers')
    .select('id_number, id_expiry, id_state')
    .eq('id', input.customerId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (!before) return { error: 'not_found' }

  const patch: { id_number: string; id_expiry?: string; id_state?: string; updated_by: string } = {
    id_number: number,
    updated_by: userId,
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(input.expiry)) patch.id_expiry = input.expiry
  if (/^[A-Z]{2}$/.test(input.state.trim().toUpperCase())) {
    patch.id_state = input.state.trim().toUpperCase()
  }

  const { error } = await supabase
    .from('customers')
    .update(patch)
    .eq('id', input.customerId)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'customers',
    recordId: input.customerId,
    changes: { kind: 'id_from_scan', before, after: patch },
  })

  revalidatePath(`/customers/${input.customerId}`)
  return { ok: true }
}

export async function banCustomerAction(
  formData: FormData,
): Promise<{ ok?: boolean; error?: string }> {
  const raw = {
    customer_id: formData.get('customer_id'),
    is_banned: formData.get('is_banned') === 'on' ? true : false,
    reason: formData.get('reason'),
  }
  const parsed = banCustomerSchema.safeParse(raw)
  if (!parsed.success) return { error: 'validation_failed' }

  // A ban is a blocking alert on every kind of transaction (rule 61), so it
  // takes the alerts' permissions: adding one to ban, REMOVING one to lift
  // it. Any staff member could do both until 2026-12-14, which let a clerk
  // lift a block only a manager may override.
  const { tenantId, supabase, userId } = await resolveCustomerTenant(
    parsed.data.customer_id,
    parsed.data.is_banned ? 'customers.alerts' : 'customers.alerts_remove',
  )

  const { error } = await supabase
    .from('customers')
    .update({
      is_banned: parsed.data.is_banned,
      banned_reason: parsed.data.is_banned ? parsed.data.reason : null,
      banned_at: parsed.data.is_banned ? new Date().toISOString() : null,
      banned_by: parsed.data.is_banned ? userId : null,
      updated_by: userId,
    })
    .eq('id', parsed.data.customer_id)
    .eq('tenant_id', tenantId)
  if (error) {
    // Not saved: no audit row saying this customer was banned / cleared,
    // and the screen is told.
    console.error('[customers.ban] update failed', parsed.data.customer_id, error.message)
    return { error: 'update_failed' }
  }

  await logAudit({
    tenantId,
    userId,
    action: parsed.data.is_banned ? 'ban' : 'unban',
    tableName: 'customers',
    recordId: parsed.data.customer_id,
    changes: { reason: parsed.data.reason ?? null },
  })

  revalidatePath(`/customers/${parsed.data.customer_id}`)
  revalidatePath('/customers')
  return { ok: true }
}

/**
 * Soft delete with a reason (patches/0159). Owner / chain_admin / manager.
 * Rule 13 gate first; the audit row keeps who the customer was. Restore
 * from the list's Deleted filter.
 */
export async function deleteCustomerAction(
  _prev: { error?: string },
  formData: FormData,
): Promise<{ error?: string }> {
  const id = (formData.get('id') as string | null)?.trim()
  if (!id) return { error: 'missing_id' }

  const { tenantId, supabase, userId } = await resolveCustomerTenant(id, 'customers.delete')

  const parsed = parseDeleteReason(
    CUSTOMER_DELETE_REASONS,
    formData.get('reason'),
    formData.get('note'),
    await voidReasonOptionalAt(tenantId),
  )
  if (!parsed.ok) return { error: parsed.error }

  // CLAUDE.md Rule 13: no delete while work is open or the jurisdiction's
  // record-retention window is running. Soft delete only, even then.
  const gate = await canDeleteCustomer({
    supabase,
    customerId: id,
    tenantId,
    rules: await loadTenantRules(supabase, tenantId),
  })
  if (!gate.canDelete) {
    return {
      error: `delete_blocked:${gate.reasons.join(',')}:${gate.blockedUntil ?? ''}`,
    }
  }

  const { data: who } = await supabase
    .from('customers')
    .select('first_name, last_name, phone, id_number, legacy_ref')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .maybeSingle()

  const { error } = await supabase
    .from('customers')
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: userId,
      deleted_reason: parsed.reason,
      updated_by: userId,
    })
    .eq('id', id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await logAudit({
    tenantId,
    userId,
    action: 'soft_delete',
    tableName: 'customers',
    recordId: id,
    changes: { reason: parsed.reason, note: parsed.note, customer: who },
  })

  revalidatePath('/customers')
  redirect('/customers')
}

/**
 * Bring a deleted customer back. A merged customer stays merged
 * (`customerRestoreBlock`): their records already live on the winner.
 */
export async function restoreCustomerAction(
  _prev: { ok?: boolean; error?: string },
  formData: FormData,
): Promise<{ ok?: boolean; error?: string }> {
  const id = (formData.get('id') as string | null)?.trim()
  if (!id) return { error: 'missing_id' }

  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { supabase, userId } = await requirePermission(ctx.tenantId, 'customers.delete')

  const { data: c } = await supabase
    .from('customers')
    .select('id, merged_into_id, deleted_reason')
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
    .not('deleted_at', 'is', null)
    .maybeSingle()
  if (!c) return { error: 'not_found' }
  const block = customerRestoreBlock(c)
  if (block) return { error: `restore_blocked:${block}` }

  const { error } = await supabase
    .from('customers')
    .update({ deleted_at: null, deleted_by: null, deleted_reason: null, updated_by: userId })
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
  // A unique index (xPawn number, portal login) taken by a live customer
  // since the delete: they are the same person — merge, don't restore.
  if (error) return { error: error.code === '23505' ? 'restore_blocked:duplicate' : error.message }

  await logAudit({
    tenantId: ctx.tenantId,
    userId,
    action: 'restore',
    tableName: 'customers',
    recordId: id,
    changes: { was_deleted_for: c.deleted_reason },
  })

  revalidatePath('/customers')
  revalidatePath(`/customers/${id}`)
  return { ok: true }
}

export async function uploadCustomerDocumentAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const raw = {
    customer_id: formData.get('customer_id'),
    kind: formData.get('kind'),
    id_type: formData.get('id_type'),
    id_number: formData.get('id_number'),
    id_state: formData.get('id_state'),
    id_expiry: formData.get('id_expiry'),
  }
  const parsed = customerDocumentUploadSchema.safeParse(raw)
  if (!parsed.success) return { error: 'validation_failed' }

  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return { error: 'no_file' }
  if (file.size > MAX_DOCUMENT_BYTES) return { error: 'too_large' }
  // Not file.type — Windows reports '' for iPhone .HEIC files. See
  // src/lib/uploads/mime.ts.
  const mime = resolveUploadMime(file)
  if (!ALLOWED_DOCUMENT_MIME_TYPES.includes(mime as never)) {
    return { error: 'mime_not_allowed' }
  }

  const { tenantId, supabase, userId } = await resolveCustomerTenant(
    parsed.data.customer_id,
  )

  // HEIC in, JPEG out — otherwise the scan is a file staff can download but
  // never see inline. See src/lib/uploads/convert.ts.
  const up = await prepareUpload(file, mime)

  const path = customerDocumentPath({
    tenantId,
    customerId: parsed.data.customer_id,
    kind: parsed.data.kind,
    mimeType: up.mime,
    filename: up.filename,
  })

  await uploadToBucket({
    bucket: CUSTOMER_DOCUMENTS_BUCKET,
    path,
    body: up.body,
    contentType: up.mime,
  })

  const { data: docRow, error } = await supabase
    .from('customer_documents')
    .insert({
      tenant_id: tenantId,
      customer_id: parsed.data.customer_id,
      kind: parsed.data.kind,
      storage_path: path,
      mime_type: up.mime,
      byte_size: up.size,
      id_type: parsed.data.id_type ?? null,
      id_number: parsed.data.id_number,
      id_state: parsed.data.id_state,
      id_expiry: parsed.data.id_expiry,
      created_by: userId,
    })
    .select('id')
    .single()

  if (error) {
    // Best effort: try to clean up the uploaded file. If it fails, the
    // orphan is recoverable but the DB row is the harder inconsistency.
    await deleteFromBucket({ bucket: CUSTOMER_DOCUMENTS_BUCKET, path }).catch(
      () => {},
    )
    return { error: error.message }
  }

  if (docRow?.id) {
    await logAudit({
      tenantId,
      userId,
      action: 'doc_upload',
      tableName: 'customer_documents',
      recordId: docRow.id,
      changes: {
        customer_id: parsed.data.customer_id,
        kind: parsed.data.kind,
        mime_type: up.mime,
        // Record the transcode so the audit trail explains why the stored
        // bytes differ from what the clerk picked.
        converted_from: up.converted ? mime : undefined,
      },
    })
  }

  revalidatePath(`/customers/${parsed.data.customer_id}`)
  return {}
}

export async function uploadCustomerPhotoAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const customerId = (formData.get('customer_id') as string | null)?.trim()
  if (!customerId) return { error: 'missing customer_id' }

  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return { error: 'no_file' }
  if (file.size > MAX_DOCUMENT_BYTES) return { error: 'too_large' }
  const mime = resolveUploadMime(file)
  if (!ALLOWED_DOCUMENT_MIME_TYPES.includes(mime as never)) {
    return { error: 'mime_not_allowed' }
  }

  const { tenantId, supabase, userId } = await resolveCustomerTenant(customerId)

  const up = await prepareUpload(file, mime)

  const path = customerPhotoPath({
    tenantId,
    customerId,
    mimeType: up.mime,
    filename: up.filename,
  })

  await uploadToBucket({
    bucket: CUSTOMER_DOCUMENTS_BUCKET,
    path,
    body: up.body,
    contentType: up.mime,
  })

  const { error } = await supabase
    .from('customers')
    .update({ photo_url: path, updated_by: userId })
    .eq('id', customerId)
    .eq('tenant_id', tenantId)

  if (error) {
    await deleteFromBucket({ bucket: CUSTOMER_DOCUMENTS_BUCKET, path }).catch(
      () => {},
    )
    return { error: error.message }
  }

  // The prior photo's file is KEPT: every pawn and buy copies the
  // customer's photo_url into its compliance_log row (rule 15), so the
  // police record still points at it (and rule 13 retention applies).

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'customers',
    recordId: customerId,
    changes: { photo_swapped: true },
  })

  revalidatePath(`/customers/${customerId}`)
  return {}
}

/**
 * Takes the photo off the customer's record. The file stays in the bucket,
 * for the same reason a swap keeps it: compliance_log rows point at it.
 */
export async function removeCustomerPhotoAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const customerId = (formData.get('customer_id') as string | null)?.trim()
  if (!customerId) return { error: 'missing customer_id' }

  const { tenantId, supabase, userId } = await resolveCustomerTenant(customerId)

  const { error } = await supabase
    .from('customers')
    .update({ photo_url: null, updated_by: userId })
    .eq('id', customerId)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'customers',
    recordId: customerId,
    changes: { photo_removed: true, storage_object_kept: true },
  })

  revalidatePath(`/customers/${customerId}`)
  return {}
}

/**
 * Remove an ID scan / signature from a customer's file.
 *
 * CLAUDE.md Rule 13 — these are regulated records:
 *   - permission 'customers.documents_delete' (owner / manager by default);
 *   - while a loan is open or a pawn / buy is inside the jurisdiction's
 *     retention window, the LAST document of its kind stays (a replaced
 *     scan can still be removed) — decideDocumentDelete;
 *   - the row is soft-deleted and the stored file is KEPT. Nothing on this
 *     path destroys the object in the bucket.
 */
export async function deleteCustomerDocumentAction(
  formData: FormData,
): Promise<{ error?: string }> {
  const documentId = (formData.get('document_id') as string | null)?.trim()
  const customerId = (formData.get('customer_id') as string | null)?.trim()
  if (!documentId || !customerId) return { error: 'missing_id' }

  const { tenantId, supabase, userId } = await resolveCustomerTenant(
    customerId,
    'customers.documents_delete',
  )

  // RLS already gates this read to the tenant; the customer_id filter makes
  // sure the document really belongs to the customer the gate is run for.
  const { data: doc } = await supabase
    .from('customer_documents')
    .select('id, kind, storage_path')
    .eq('id', documentId)
    .eq('tenant_id', tenantId)
    .eq('customer_id', customerId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!doc) return { error: 'document_not_found' }

  const [gate, others] = await Promise.all([
    canDeleteCustomer({
      supabase,
      customerId,
      tenantId,
      rules: await loadTenantRules(supabase, tenantId),
    }),
    supabase
      .from('customer_documents')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('customer_id', customerId)
      .eq('kind', doc.kind)
      .is('deleted_at', null)
      .neq('id', doc.id),
  ])
  if (others.error) return { error: 'document_check_failed' }

  const decision = decideDocumentDelete({
    gate,
    otherLiveSameKind: others.count ?? 0,
  })
  if (!decision.allow) return { error: decision.error }

  const { error: delErr } = await supabase
    .from('customer_documents')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', doc.id)
    .eq('tenant_id', tenantId)
  if (delErr) return { error: 'document_delete_failed' }

  // Touch the customer's updated_by so the audit trail picks up the change.
  await supabase
    .from('customers')
    .update({ updated_by: userId })
    .eq('id', customerId)
    .eq('tenant_id', tenantId)

  await logAudit({
    tenantId,
    userId,
    action: 'doc_delete',
    tableName: 'customer_documents',
    recordId: documentId,
    changes: {
      customer_id: customerId,
      kind: doc.kind,
      // The file stays in the bucket; only the row is hidden.
      storage_object_kept: true,
    },
  })

  revalidatePath(`/customers/${customerId}`)
  return {}
}


export type AdjustLoyaltyPointsState = {
  error?: 'validation_failed' | 'reason_too_short' | 'would_go_negative' | 'insert_failed' | string
  ok?: boolean
}

export async function adjustLoyaltyPointsAction(
  _prev: AdjustLoyaltyPointsState,
  formData: FormData,
): Promise<AdjustLoyaltyPointsState> {
  const customerIdRaw = formData.get('customer_id')
  if (typeof customerIdRaw !== 'string' || !customerIdRaw) {
    return { error: 'validation_failed' }
  }
  const deltaRaw = formData.get('delta')
  const reasonRaw = formData.get('reason')
  const delta = Number.parseInt(String(deltaRaw ?? ''), 10)
  if (!Number.isFinite(delta) || delta === 0) return { error: 'validation_failed' }
  const reason = String(reasonRaw ?? '').trim()
  if (reason.length < 3) return { error: 'reason_too_short' }

  const { tenantId, userId } = await resolveCustomerTenant(customerIdRaw)
  await requirePermission(tenantId, 'customers.loyalty')

  const admin = createAdminClient()
  const result = await recordManualAdjust({
    admin,
    tenantId,
    customerId: customerIdRaw,
    delta,
    reason,
    performedBy: userId,
  })
  if ('error' in result) return { error: result.error }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'customers',
    recordId: customerIdRaw,
    changes: { kind: 'loyalty_adjust', delta, reason },
  })

  revalidatePath(`/customers/${customerIdRaw}`)
  return { ok: true }
}

export type ResetReferralCodeState = { error?: string; ok?: boolean; code?: string }

export async function resetReferralCodeAction(
  _prev: ResetReferralCodeState,
  formData: FormData,
): Promise<ResetReferralCodeState> {
  const customerIdRaw = formData.get('customer_id')
  if (typeof customerIdRaw !== 'string' || !customerIdRaw) {
    return { error: 'validation_failed' }
  }

  const { tenantId, userId } = await resolveCustomerTenant(customerIdRaw)
  await requirePermission(tenantId, 'customers.loyalty')

  const admin = createAdminClient()
  const code = await resetReferralCode(admin, customerIdRaw)

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'customers',
    recordId: customerIdRaw,
    changes: { kind: 'referral_code_reset' },
  })

  revalidatePath(`/customers/${customerIdRaw}`)
  return { ok: true, code }
}
