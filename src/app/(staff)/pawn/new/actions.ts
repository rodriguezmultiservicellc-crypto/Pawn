'use server'

import { loadClerkInitials } from '@/lib/compliance/clerk'
import { missingPledgorFields, pledgorIncompleteError } from '@/lib/customers/pledgor-record'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import {
  collateralItemSchema,
  loanCreateSchema,
  ALLOWED_SIGNATURE_MIME_TYPES,
  MAX_SIGNATURE_BYTES,
  type CollateralItemInput,
} from '@/lib/validations/loan'
import { CUSTOMER_DOCUMENTS_BUCKET, uploadToBucket } from '@/lib/supabase/storage'
import { confirmIntakePhotos } from '@/lib/uploads/intake-photos-server'
import { extensionForUpload as pickExt, resolveUploadMime } from '@/lib/uploads/mime'
import { prepareUpload } from '@/lib/uploads/convert'
import { logAudit } from '@/lib/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { intakeGate } from '@/lib/compliance/ofac/screen'
import { customerAlertGate, markOverrideUsed } from '@/lib/customers/alerts-server'
import { doNotBuyGate } from '@/lib/leadsonline/do-not-buy'
import {
  hasUnconfirmedItems,
  ITEMS_UNCONFIRMED,
  readCollateralRows,
} from '@/lib/pawn/intake-form'
import { collateralSnapshot } from '@/lib/pawn/collateral-snapshot'
import { PLEDGOR_SNAPSHOT_COLUMNS, pledgorSnapshot } from '@/lib/compliance/pledgor-snapshot'
import { gemstoneText } from '@/lib/pawn/stones'
import { addDaysIso } from '@/lib/pawn/math'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import {
  exceedsCap,
  maxMonthlyRate,
  todayInTimezone,
} from '@/lib/jurisdictions/rules'
import { checkPlanLimit, countActiveLoans } from '@/lib/saas/gates'
import { checkStaleSpotGate } from '@/lib/spot-prices/stale-gate'
import { isSolidMetal, meltMetalFromItem } from '@/lib/spot-prices/purity'
import {
  computeSuggestedLoan,
  type CollateralLoanInput,
  type SuggestedLoanResult,
} from '@/lib/pawn/suggested-loan'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { MetalType } from '@/types/database-aliases'
import { requireOpenRegister } from '@/lib/pos/registers-server'
import { registerClosedCode } from '@/lib/pos/register-errors'

export type CreateLoanState = {
  error?: string
  fieldErrors?: Record<string, string>
}

const VALID_METALS: ReadonlyArray<MetalType> = [
  'gold',
  'silver',
  'platinum',
  'palladium',
  'rose_gold',
  'white_gold',
  'tungsten',
  'titanium',
  'stainless_steel',
  'mixed',
  'none',
  'other',
]

export type SuggestLoanState =
  | { status: 'idle' }
  | { status: 'error'; error: string }
  | { status: 'ok'; result: SuggestedLoanResult }

/**
 * Inline calculator action — reads the SAME collateral_<n>_* field
 * names that the pawn-new form's CollateralItemsList writes, so the
 * operator can hit "Calculate" inline and get a suggested principal
 * without leaving the page. The math is
 * lib/pawn/suggested-loan.computeSuggestedLoan.
 */
export async function suggestLoanFromCollateralAction(
  _prev: SuggestLoanState,
  formData: FormData,
): Promise<SuggestLoanState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  // Module gate, as createLoanAction below (rule 16).
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_pawn')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_pawn) redirect('/dashboard')

  await requirePermission(ctx.tenantId, 'pawn.suggest_loan')

  const countRaw = formData.get('collateral_count')
  const count = Math.max(
    0,
    Math.min(50, parseInt(String(countRaw ?? '0'), 10) || 0),
  )

  const collateral: CollateralLoanInput[] = []
  for (let i = 0; i < count; i++) {
    const metalRaw = String(formData.get(`collateral_${i}_metal_type`) ?? '')
      .trim()
    const metal = (
      VALID_METALS.includes(metalRaw as MetalType) ? metalRaw : null
    ) as MetalType | null
    collateral.push({
      metal,
      karat: String(formData.get(`collateral_${i}_karat`) ?? '').trim() || null,
      weightGrams:
        String(formData.get(`collateral_${i}_weight_grams`) ?? '').trim() ||
        null,
      coating: String(formData.get(`collateral_${i}_coating`) ?? '').trim() || null,
      estValue:
        String(formData.get(`collateral_${i}_est_value`) ?? '').trim() || null,
      appraisedValue: null, // pawn-new flow doesn't expose this; appraisal
                            // links happen later from the /pawn/<id> page.
    })
  }

  if (collateral.length === 0) {
    return { status: 'error', error: 'no_rows' }
  }

  const ltvRaw = String(formData.get('ltv_percent') ?? '').trim()
  const ltvParsed = ltvRaw === '' ? null : parseFloat(ltvRaw)

  try {
    const result = await computeSuggestedLoan({
      tenantId: ctx.tenantId,
      collateral,
      ltvPercent: ltvParsed,
    })
    return { status: 'ok', result }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown'
    return { status: 'error', error: msg }
  }
}


type ComplianceInsertChanges =
  Database['public']['Tables']['compliance_log']['Insert']['customer_snapshot']

function newUuid(): string {
  return crypto.randomUUID()
}

export async function createLoanAction(
  _prev: CreateLoanState,
  formData: FormData,
): Promise<CreateLoanState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  // Module + role gate.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_pawn')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_pawn) redirect('/dashboard')

  const { supabase, userId } = await requirePermission(ctx.tenantId, 'pawn.tickets')

  const tenantId = ctx.tenantId

  // The loan is handed out in cash from the drawer that takes pawn money:
  // it must be open (patches/0189; Eddy, 2026-12-02).
  const drawer = await requireOpenRegister(tenantId, 'pawn')
  if (!drawer.ok) return { error: registerClosedCode(drawer.registerName) }

  // Plan-tier gate: enforce max_active_loans BEFORE validation so the
  // operator sees an upgrade prompt instead of a generic field error.
  const activeLoanCount = await countActiveLoans(tenantId)
  const limitCheck = await checkPlanLimit(
    tenantId,
    'max_active_loans',
    activeLoanCount,
  )
  if (!limitCheck.allowed) {
    return {
      error: `plan_limit_reached:max_active_loans:${limitCheck.current}/${limitCheck.limit ?? 0}:${limitCheck.planCode ?? '—'}`,
    }
  }

  // Issue date is always the shop's local today (no back-dating from
  // intake); maturity is derived from it below.
  const rules = await loadTenantRules(supabase, tenantId)
  const issueDate = todayInTimezone(rules.timezone)
  const termDaysRaw = String(formData.get('term_days') ?? '').trim()
  const termDays = parseInt(termDaysRaw || '0', 10) || 0
  const computedDueDate = termDays > 0 ? addDaysIso(issueDate, termDays) : null

  const collateralRaw = readCollateralRows(formData)
  // An item filled by voice must be checked by the clerk first.
  if (hasUnconfirmedItems(collateralRaw)) return { error: ITEMS_UNCONFIRMED }

  const parsed = loanCreateSchema.safeParse({
    customer_id: formData.get('customer_id'),
    principal: formData.get('principal'),
    interest_rate_monthly: formData.get('interest_rate_monthly'),
    min_monthly_charge: formData.get('min_monthly_charge'),
    term_days: termDays,
    issue_date: issueDate,
    due_date: computedDueDate,
    signature_path: null,
    notes: formData.get('notes'),
    collateral: collateralRaw.map((r) => ({
      ...r.raw,
      // Photo path filled in below after upload.
      photo_path: null,
    })),
  })

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.')
      if (path) fieldErrors[path] = issue.message
    }
    return { fieldErrors }
  }

  const v = parsed.data

  // Each item's photos are already in storage (uploaded by the browser):
  // check every list is this shop's and every file is there BEFORE anything
  // is written, so a ticket never lands short of a photo the clerk saw.
  const photoLists: string[][] = []
  for (const row of collateralRaw) {
    const confirmed = await confirmIntakePhotos(row.raw.photos, tenantId, 'inventory-photos')
    if (!confirmed.ok) return { error: 'photos_missing' }
    photoLists.push(confirmed.paths)
  }

  // Stale spot-price guard (24h rule): a loan whose collateral is priced
  // off a stale feed needs a manager's confirmation. A loan on a laptop
  // never touches spot, so it passes untouched.
  const staleGate = await checkStaleSpotGate({
    formData,
    canConfirm: ctx.can('pawn.old_spot_prices'),
    involvesMetal: v.collateral.some(
      (c) => meltMetalFromItem(c.metal_type) != null && isSolidMetal(c.coating),
    ),
  })
  if (!staleGate.ok) return { error: staleGate.error }

  // Tenant-wide minimum loan amount (patches/0022). Read AFTER schema
  // validation so we don't run a query on a malformed submission, but
  // BEFORE customer lookup / inserts so a too-small loan never lands
  // partially in the DB.
  // settings is owner-only under RLS (rule 53): service role after the guard above.
  const { data: settingsRow } = await createAdminClient()
    .from('settings')
    .select('min_loan_amount')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const tenantMin =
    settingsRow?.min_loan_amount == null
      ? null
      : Number(settingsRow.min_loan_amount)
  if (tenantMin != null && v.principal < tenantMin) {
    return {
      fieldErrors: {
        principal: `principal_below_tenant_min:${tenantMin.toFixed(2)}`,
      },
    }
  }

  // Statutory limits (patches/0048). The loans trigger enforces the same
  // rules; checking here returns a translatable code instead of a raw
  // Postgres error.
  const { jurisdiction } = rules
  if (jurisdiction) {
    if (jurisdiction.min_term_days != null && v.term_days < jurisdiction.min_term_days) {
      return { error: `jurisdiction_term_min:${jurisdiction.min_term_days}` }
    }
    if (jurisdiction.max_term_days != null && v.term_days > jurisdiction.max_term_days) {
      return { error: `jurisdiction_term_max:${jurisdiction.max_term_days}` }
    }
    const cap = maxMonthlyRate(jurisdiction, v.principal)
    if (exceedsCap(v.interest_rate_monthly, cap)) {
      return { error: `jurisdiction_rate_cap:${cap!.toFixed(4)}` }
    }
    if (
      jurisdiction.min_charge_cap != null &&
      (v.min_monthly_charge ?? 0) > jurisdiction.min_charge_cap
    ) {
      return { error: `jurisdiction_min_charge_cap:${jurisdiction.min_charge_cap}` }
    }
  }

  // Defense in depth: re-validate the customer belongs to this tenant.
  const { data: customer } = await supabase
    .from('customers')
    .select(PLEDGOR_SNAPSHOT_COLUMNS)
    .eq('id', v.customer_id)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!customer) return { error: 'customer_not_found' }

  // FL 539.001(8)(b): the ticket must carry the pledgor's full record.
  const missing = missingPledgorFields(customer, issueDate)
  if (missing.length > 0) return { error: pledgorIncompleteError(missing) }

  // Customer alerts (patches/0222): a blocking alert or the ban is refused
  // unless someone allowed to override approved it on the picker's popup.
  const alertGate = await customerAlertGate({ tenantId, customerId: v.customer_id, kind: 'pawn', userId })
  if (!alertGate.ok) return { error: alertGate.error }

  // OFAC SDN screening (patches/0051). Refuses the intake on an unreviewed
  // potential match or a confirmed match.
  const gate = await intakeGate({
    admin: createAdminClient(),
    tenantId,
    customerId: v.customer_id,
    context: 'pawn_intake',
    userId,
  })
  if (!gate.ok) return { error: gate.code }

  // LeadsOnline Do Not Buy list (lib/leadsonline/do-not-buy): a match is refused.
  const dnb = await doNotBuyGate({ tenantId, customerId: v.customer_id, userId, context: 'pawn_intake' })
  if (!dnb.ok) return { error: dnb.code }

  // The signature's size and type are checked BEFORE the loan is written: a
  // file refused after the insert left a numbered ticket behind.
  const sigFile = formData.get('signature_file')
  if (sigFile instanceof File && sigFile.size > 0) {
    if (sigFile.size > MAX_SIGNATURE_BYTES) {
      return { error: 'signature_too_large' }
    }
    if (!ALLOWED_SIGNATURE_MIME_TYPES.includes(resolveUploadMime(sigFile) as never)) {
      return { error: 'signature_mime_not_allowed' }
    }
  }

  // Phase 1 of intake: insert the loan first to obtain the id (for storage paths).
  // Trigger assigns ticket_number.
  const { data: loanRow, error: loanErr } = await supabase
    .from('loans')
    .insert({
      tenant_id: tenantId,
      customer_id: v.customer_id,
      principal: v.principal,
      interest_rate_monthly: v.interest_rate_monthly,
      // Snapshot of the selected rate's min_monthly_charge floor, frozen
      // for the life of the loan. Null = no floor applies to this loan.
      min_monthly_charge: v.min_monthly_charge,
      term_days: v.term_days,
      issue_date: v.issue_date,
      // Always derived: maturity = issue + term (FL 539.001(8)(b)6.b). A
      // client-sent due_date is never trusted.
      due_date: addDaysIso(v.issue_date, v.term_days),
      status: 'active',
      is_printed: false,
      notes: v.notes,
      created_by: userId,
      updated_by: userId,
    })
    .select('id, ticket_number')
    .single()

  if (loanErr || !loanRow) {
    return { error: loanErr?.message ?? 'insert_failed' }
  }

  const loanId = loanRow.id
  await markOverrideUsed(tenantId, alertGate.overrideId, loanId)

  // Upload signature, if provided. Bucket: customer-documents (same RLS as
  // ID scans). Path: <tenantId>/<customerId>/loans/<loanId>/signature_<uuid>.<ext>
  // (Its size and type were checked above, before the loan was written.)
  let signaturePath: string | null = null
  if (sigFile instanceof File && sigFile.size > 0) {
    const sigMime = resolveUploadMime(sigFile)
    const sigUp = await prepareUpload(sigFile, sigMime)
    const ext = pickExt(sigUp.mime, sigUp.filename)
    const path = `${tenantId}/${v.customer_id}/loans/${loanId}/signature_${newUuid()}.${ext}`
    try {
      await uploadToBucket({
        bucket: CUSTOMER_DOCUMENTS_BUCKET,
        path,
        body: sigUp.body,
        contentType: sigUp.mime,
      })
      signaturePath = path
    } catch (err) {
      // Non-fatal — let the loan exist without a signature for now; clerk can
      // upload after. Surface to the user though.
      console.error('[pawn.create] signature upload failed', err)
    }
  }

  // The snapshot rows: the main photo in photo_path, the rest in
  // extra_photo_paths (patches/0114).
  const collateralInserts: Array<
    CollateralItemInput & { photo_path: string | null; extra_photo_paths: string[] }
  > = []
  for (let i = 0; i < v.collateral.length; i++) {
    const item = v.collateral[i]
    const [mainPhoto = null, ...extraPhotos] = photoLists[i] ?? []
    // Validate the row again with photo_path (paranoia + uniform shape).
    const rowParsed = collateralItemSchema.safeParse({
      ...item,
      photo_path: mainPhoto,
    })
    if (!rowParsed.success) continue
    // The one place the stones become the line the ticket prints: the boxes
    // plus the notes (patches/0106). The row never changes after this, so
    // the line and the boxes cannot drift apart.
    const gemstones = gemstoneText(rowParsed.data.stones, rowParsed.data.gemstone_notes)
    collateralInserts.push({
      ...rowParsed.data,
      gemstone_description: gemstones !== '' ? gemstones : rowParsed.data.gemstone_description,
      position: i,
      extra_photo_paths: extraPhotos,
    })
  }

  if (collateralInserts.length === 0) {
    return { error: 'no_valid_collateral' }
  }

  const { error: collErr } = await supabase.from('loan_collateral_items').insert(
    collateralInserts.map((it) => ({
      loan_id: loanId,
      tenant_id: tenantId,
      description: it.description,
      category: it.category,
      metal_type: it.metal_type ?? null,
      karat: it.karat,
      weight_grams: it.weight_grams,
      coating: it.coating,
      jewelry_size: it.jewelry_size,
      color: it.color,
      gemstone_description: it.gemstone_description,
      stones: it.stones,
      gemstone_notes: it.gemstone_notes,
      jewelry_gender: it.jewelry_gender,
      jewelry_style: it.jewelry_style,
      jewelry_brand: it.jewelry_brand,
      jewelry_model: it.jewelry_model,
      jewelry_serial: it.jewelry_serial,
      unique_marks: it.unique_marks,
      est_value: it.est_value,
      photo_path: it.photo_path,
      extra_photo_paths: it.extra_photo_paths,
      position: it.position,
      pawn_category_slug: it.pawn_category_slug,
      pawn_subcategory_slug: it.pawn_subcategory_slug,
      firearm_make: it.firearm_make,
      firearm_model: it.firearm_model,
      firearm_caliber: it.firearm_caliber,
      firearm_importer: it.firearm_importer,
      firearm_serial_number: it.firearm_serial_number,
      firearm_type: it.firearm_type,
      firearm_barrel_length_inches: it.firearm_barrel_length_inches,
      firearm_action_type: it.firearm_action_type,
      firearm_capacity: it.firearm_capacity,
      firearm_finish: it.firearm_finish,
      firearm_number_of_barrels: it.firearm_number_of_barrels,
      electronic_brand: it.electronic_brand,
      electronic_model: it.electronic_model,
      electronic_serial: it.electronic_serial,
      tool_brand: it.tool_brand,
      tool_model: it.tool_model,
      tool_serial: it.tool_serial,
      general_brand: it.general_brand,
      general_model: it.general_model,
      general_serial: it.general_serial,
      item_size: it.item_size,
    })),
  )
  if (collErr) {
    return { error: collErr.message }
  }

  // Update the loan with signature_path if we got one.
  if (signaturePath) {
    await supabase
      .from('loans')
      .update({ signature_path: signaturePath })
      .eq('id', loanId)
      .eq('tenant_id', tenantId)
  }

  // Issue event.
  await supabase.from('loan_events').insert({
    loan_id: loanId,
    tenant_id: tenantId,
    event_type: 'issued',
    amount: v.principal,
    principal_paid: 0,
    interest_paid: 0,
    fees_paid: 0,
    payment_method: null,
    notes: null,
    performed_by: userId,
  })

  // Compliance log — write-once intake snapshot. The 0001 schema models this
  // as event_type='pawn_intake' + source_table='loans' + source_id. Snapshots
  // are JSONB so the police-report exporter has a deterministic source.
  const customerSnapshot = pledgorSnapshot(customer, gate.screeningId)

  const itemsSnapshot = collateralInserts.map((it) => ({
    ...collateralSnapshot(it),
    photo_path: it.photo_path,
    extra_photo_paths: it.extra_photo_paths,
    position: it.position,
  })) as unknown as ComplianceInsertChanges

  await supabase.from('compliance_log').insert({
    tenant_id: tenantId,
    source_table: 'loans',
    source_id: loanId,
    event_type: 'pawn_intake',
    customer_snapshot: customerSnapshot,
    items_snapshot: itemsSnapshot,
    amount: v.principal,
    // The police upload's <ticket_number> and <clerk> (patches/0111).
    reference_number: loanRow.ticket_number,
    // The maturity date on the ticket, frozen for the police record
    // (patches/0125): same derivation as the loan's due_date above.
    redeem_by: addDaysIso(v.issue_date, v.term_days),
    clerk: await loadClerkInitials(supabase, userId),
  })

  await logAudit({
    tenantId,
    userId,
    action: 'create',
    tableName: 'loans',
    recordId: loanId,
    changes: {
      ticket_number: loanRow.ticket_number,
      principal: v.principal,
      interest_rate_monthly: v.interest_rate_monthly,
      min_monthly_charge: v.min_monthly_charge,
      term_days: v.term_days,
      customer_id: v.customer_id,
      collateral_count: collateralInserts.length,
      collateral_categories: collateralInserts.map((it) => ({
        pos: it.position,
        cat: it.pawn_category_slug,
        sub: it.pawn_subcategory_slug,
      })),
      // Manager confirmed issuing against a stale spot price (null when fresh).
      stale_spot_ack: staleGate.acknowledged
        ? {
            confirmed_by: userId,
            spot_fetched_at: staleGate.freshness.newestFetchedAt,
            spot_age_hours: staleGate.freshness.ageHours,
          }
        : null,
    },
  })

  // If this intake was finalized from a saved draft, soft-delete the draft so
  // it stops showing on /pawn/drafts. Best-effort — the loan is already
  // committed; a stale draft is harmless. loan_drafts isn't in the generated
  // Database type yet (lands on the next `npm run db:types` after 0045), so
  // we reach it through a generically-typed client.
  const draftId = String(formData.get('draft_id') ?? '').trim()
  if (draftId) {
    const draftsDb = supabase as unknown as SupabaseClient
    await draftsDb
      .from('loan_drafts')
      .update({ deleted_at: new Date().toISOString(), updated_by: userId })
      .eq('id', draftId)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
  }

  revalidatePath('/pawn')
  // Back to the Pawns list (Eddy, 2026-11-25), which asks to print the new
  // ticket at once (?print=<id>) — the customer signs the printed ticket
  // before leaving the counter.
  redirect(`/pawn?print=${loanId}`)
}
