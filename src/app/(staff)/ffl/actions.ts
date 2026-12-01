'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { FFL_CORRECTABLE, FIREARM_TYPES, fflError, type FflError } from '@/lib/ffl/firearm'
import { FFL_DOCUMENTS_BUCKET, fflContext, loadCorrections, type BookCorrection } from '@/lib/ffl/server'

type Result = { ok: true } | { ok: false; error: FflError }

const text = (min: number, max: number) => z.string().trim().min(min).max(max)
const optText = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null))

// ── Release a redeemed firearm (4473 + NICS) ────────────────────────────────
const releaseSchema = z.object({ loanId: z.uuid(), form4473: text(1, 40), nics: text(1, 40) })

export async function releaseFirearmAction(input: z.input<typeof releaseSchema>): Promise<Result> {
  const { tenantId, userId } = await fflContext()
  const p = releaseSchema.safeParse(input)
  if (!p.success) return { ok: false, error: 'ffl_4473_required' }
  const { data, error } = await createAdminClient().rpc('ffl_release_redeemed', {
    p_tenant_id: tenantId,
    p_user_id: userId,
    p_loan_id: p.data.loanId,
    p_form_4473: p.data.form4473,
    p_nics: p.data.nics,
  })
  if (error) return { ok: false, error: fflError(error.message) }
  await logAudit({
    tenantId, userId, action: 'ffl_release', tableName: 'loans', recordId: p.data.loanId,
    changes: { form_4473_number: p.data.form4473, nics_transaction_number: p.data.nics, lines: data },
  })
  revalidatePath(`/pawn/${p.data.loanId}`)
  revalidatePath('/ffl')
  return { ok: true }
}

// ── 4473 + NICS before redeeming a firearm ticket (patches/0158) ───────────
export async function recordRedemptionCheckAction(input: z.input<typeof releaseSchema>): Promise<Result> {
  const { tenantId, userId } = await fflContext()
  const p = releaseSchema.safeParse(input)
  if (!p.success) return { ok: false, error: 'ffl_4473_required' }
  const { error } = await createAdminClient().rpc('ffl_record_redemption_check', {
    p_tenant_id: tenantId,
    p_user_id: userId,
    p_loan_id: p.data.loanId,
    p_form_4473: p.data.form4473,
    p_nics: p.data.nics,
  })
  if (error) return { ok: false, error: fflError(error.message) }
  await logAudit({
    tenantId, userId, action: 'ffl_release', tableName: 'loans', recordId: p.data.loanId,
    changes: { step: 'check_before_redemption', form_4473_number: p.data.form4473, nics_transaction_number: p.data.nics },
  })
  revalidatePath(`/pawn/${p.data.loanId}`)
  return { ok: true }
}

// ── 4473 + NICS before ringing up a firearm ─────────────────────────────────
const saleCheckSchema = z.object({ itemId: z.uuid(), customerId: z.uuid(), form4473: text(1, 40), nics: text(1, 40) })

export async function recordSaleCheckAction(input: z.input<typeof saleCheckSchema>): Promise<Result> {
  const { tenantId, userId } = await fflContext()
  const p = saleCheckSchema.safeParse(input)
  if (!p.success) return { ok: false, error: 'ffl_4473_required' }
  const { data, error } = await createAdminClient().rpc('ffl_record_sale_check', {
    p_tenant_id: tenantId,
    p_user_id: userId,
    p_item_id: p.data.itemId,
    p_customer_id: p.data.customerId,
    p_form_4473: p.data.form4473,
    p_nics: p.data.nics,
  })
  if (error || !data) return { ok: false, error: fflError(error?.message) }
  await logAudit({
    tenantId, userId, action: 'ffl_sale_check', tableName: 'inventory_items', recordId: p.data.itemId,
    changes: { customer_id: p.data.customerId, form_4473_number: p.data.form4473, nics_transaction_number: p.data.nics },
  })
  revalidatePath(`/inventory/${p.data.itemId}`)
  return { ok: true }
}

// ── Transfers ───────────────────────────────────────────────────────────────
const partySchema = z.object({
  date: z.iso.date().optional().or(z.literal('').transform(() => undefined)),
  ffl: text(5, 40),
  name: text(1, 200),
  address: text(1, 400),
  carrier: optText(80),
  tracking: optText(80),
  notes: optText(1000),
})

const gunSchema = z.object({
  manufacturer: text(1, 120),
  importer: optText(120),
  model: text(1, 120),
  serial_number: optText(80),
  firearm_type: z.enum(FIREARM_TYPES),
  caliber: optText(40),
  description: optText(300),
  cost: z.union([z.literal(''), z.coerce.number().min(0).max(1_000_000)]).optional()
    .transform((v) => (v === '' || v === undefined ? null : String(Math.round(v * 100) / 100))),
})

const LICENSE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])

/** The other licensee's license copy, private bucket, service role only. */
async function storeLicenseCopy(tenantId: string, file: FormDataEntryValue | null): Promise<string | null | 'bad'> {
  if (!(file instanceof File) || file.size === 0) return null
  // Server action bodies are capped at 4 MB (next.config.ts): a license scan stays under 3.5.
  if (file.size > 3.5 * 1024 * 1024 || !LICENSE_TYPES.has(file.type)) return 'bad'
  const ext = file.type === 'application/pdf' ? 'pdf' : file.type.split('/')[1]
  const path = `${tenantId}/licenses/${randomUUID()}.${ext}`
  const { error } = await createAdminClient()
    .storage.from(FFL_DOCUMENTS_BUCKET)
    .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false })
  if (error) {
    console.error('[ffl] license copy upload', error.message)
    return 'bad'
  }
  return path
}

function partyFrom(form: FormData) {
  return partySchema.safeParse({
    date: form.get('date') ?? '',
    ffl: form.get('ffl') ?? '',
    name: form.get('name') ?? '',
    address: form.get('address') ?? '',
    carrier: form.get('carrier') ?? '',
    tracking: form.get('tracking') ?? '',
    notes: form.get('notes') ?? '',
  })
}

export async function transferInAction(form: FormData): Promise<{ ok: true; id: string } | { ok: false; error: FflError }> {
  const { tenantId, userId } = await fflContext()
  const party = partyFrom(form)
  let guns: unknown
  try {
    guns = JSON.parse(String(form.get('guns') ?? '[]'))
  } catch {
    return { ok: false, error: 'invalid' }
  }
  const items = z.array(gunSchema).min(1).max(50).safeParse(guns)
  if (!party.success || !items.success) return { ok: false, error: items.success ? 'invalid' : 'ffl_item_incomplete' }
  const license = await storeLicenseCopy(tenantId, form.get('license'))
  if (license === 'bad') return { ok: false, error: 'invalid' }
  const v = party.data
  const { data, error } = await createAdminClient().rpc('ffl_transfer_in', {
    p_tenant_id: tenantId,
    p_user_id: userId,
    p_date: v.date ?? null,
    p_ffl: v.ffl,
    p_name: v.name,
    p_address: v.address,
    p_license_path: license,
    p_carrier: v.carrier,
    p_tracking: v.tracking,
    p_notes: v.notes,
    p_items: items.data,
  } as never)
  if (error || !data) return { ok: false, error: fflError(error?.message) }
  await logAudit({
    tenantId, userId, action: 'ffl_transfer_in', tableName: 'ffl_transfers', recordId: data as string,
    changes: { ffl: v.ffl, name: v.name, guns: items.data.length },
  })
  revalidatePath('/ffl')
  revalidatePath('/ffl/transfers/in')
  return { ok: true, id: data as string }
}

export async function transferOutAction(form: FormData): Promise<{ ok: true; id: string } | { ok: false; error: FflError }> {
  const { tenantId, userId } = await fflContext()
  const party = partyFrom(form)
  const ids = z.array(z.uuid()).min(1).max(50).safeParse(form.getAll('item_id').map(String))
  if (!party.success) return { ok: false, error: 'invalid' }
  if (!ids.success) return { ok: false, error: 'ffl_items_required' }
  const license = await storeLicenseCopy(tenantId, form.get('license'))
  if (license === 'bad') return { ok: false, error: 'invalid' }
  const v = party.data
  const { data, error } = await createAdminClient().rpc('ffl_transfer_out', {
    p_tenant_id: tenantId,
    p_user_id: userId,
    p_date: v.date ?? null,
    p_ffl: v.ffl,
    p_name: v.name,
    p_address: v.address,
    p_license_path: license,
    p_carrier: v.carrier,
    p_tracking: v.tracking,
    p_notes: v.notes,
    p_item_ids: ids.data,
  } as never)
  if (error || !data) return { ok: false, error: fflError(error?.message) }
  await logAudit({
    tenantId, userId, action: 'ffl_transfer_out', tableName: 'ffl_transfers', recordId: data as string,
    changes: { ffl: v.ffl, name: v.name, inventory_item_ids: ids.data },
  })
  revalidatePath('/ffl')
  revalidatePath('/ffl/transfers/out')
  return { ok: true, id: data as string }
}

/** A signed link (1 h) to a transfer's license copy. */
export async function licenseCopyUrlAction(transferId: string): Promise<string | null> {
  const { tenantId } = await fflContext()
  if (!z.uuid().safeParse(transferId).success) return null
  const admin = createAdminClient()
  const { data: t } = await admin
    .from('ffl_transfers')
    .select('license_copy_path')
    .eq('tenant_id', tenantId)
    .eq('id', transferId)
    .maybeSingle()
  if (!t?.license_copy_path) return null
  const { data } = await admin.storage.from(FFL_DOCUMENTS_BUCKET).createSignedUrl(t.license_copy_path, 3600)
  return data?.signedUrl ?? null
}

// ── Corrections (owner / manager / chain admin) ─────────────────────────────
const correctSchema = z.object({
  bookId: z.uuid(),
  field: z.enum(FFL_CORRECTABLE),
  value: z.string().trim().max(400),
  reason: text(3, 500),
})

export async function correctLineAction(input: z.input<typeof correctSchema>): Promise<Result> {
  const { tenantId, userId, canCorrect } = await fflContext()
  if (!canCorrect) return { ok: false, error: 'generic' }
  const p = correctSchema.safeParse(input)
  if (!p.success) return { ok: false, error: p.error.issues.some((i) => i.path[0] === 'reason') ? 'ffl_reason_required' : 'invalid' }
  if (p.data.field === 'firearm_type' && p.data.value && !(FIREARM_TYPES as readonly string[]).includes(p.data.value)) {
    return { ok: false, error: 'invalid' }
  }
  const { error } = await createAdminClient().rpc('ffl_book_correct', {
    p_tenant_id: tenantId,
    p_user_id: userId,
    p_book_id: p.data.bookId,
    p_field: p.data.field,
    p_value: p.data.value,
    p_reason: p.data.reason,
  })
  if (error) return { ok: false, error: fflError(error.message) }
  await logAudit({
    tenantId, userId, action: 'ffl_correction', tableName: 'ffl_book', recordId: p.data.bookId,
    changes: { field: p.data.field, new_value: p.data.value, reason: p.data.reason },
  })
  revalidatePath('/ffl')
  return { ok: true }
}

export async function lineCorrectionsAction(bookId: string): Promise<BookCorrection[]> {
  const { tenantId } = await fflContext()
  if (!z.uuid().safeParse(bookId).success) return []
  return loadCorrections(tenantId, bookId)
}

// ── The shop's license (owner / chain admin) ────────────────────────────────
const licenseSchema = z.object({
  number: text(5, 40),
  type: z.enum(['01', '02', '03', '06', '07', '08', '09', '10', '11']),
  expiresOn: z.iso.date().optional().or(z.literal('').transform(() => undefined)),
})

export async function saveLicenseAction(input: { number: string; type: string; expiresOn?: string }): Promise<Result> {
  const { tenantId, userId, isOwner } = await fflContext()
  if (!isOwner) return { ok: false, error: 'generic' }
  const p = licenseSchema.safeParse(input)
  if (!p.success) return { ok: false, error: 'invalid' }
  // tenants write: service role after the owner check (module fields are not
  // in the tenant settings form).
  const { error } = await createAdminClient()
    .from('tenants')
    .update({ ffl_number: p.data.number, ffl_license_type: p.data.type, ffl_expires_on: p.data.expiresOn ?? null })
    .eq('id', tenantId)
  if (error) return { ok: false, error: 'generic' }
  await logAudit({
    tenantId, userId, action: 'ffl_license', tableName: 'tenants', recordId: tenantId,
    changes: { ffl_number: p.data.number, ffl_license_type: p.data.type, ffl_expires_on: p.data.expiresOn ?? null },
  })
  revalidatePath('/ffl')
  return { ok: true }
}
