'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { JURISDICTION_COLUMNS } from '@/lib/jurisdictions/load'
import { toJurisdiction } from '@/lib/jurisdictions/rules'
import { SHOP_TIMEZONES } from '@/lib/jurisdictions/timezones'

const optionalDays = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.coerce.number().int().min(0).max(3650).nullable(),
  )
  .transform((v) => v ?? null)

const schema = z.object({
  jurisdiction_code: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z.string().regex(/^(US|CA)-[A-Z]{2}$/).nullable(),
    )
    .transform((v) => v ?? null),
  timezone: z.enum(SHOP_TIMEZONES),
  grace_period_days: optionalDays,
  // Blank = as many full periods as the state allows.
  loan_full_periods: z
    .preprocess(
      (v) => (v == null || (typeof v === 'string' && v.trim() === '') ? null : v),
      z.coerce.number().int().min(1).max(24).nullable(),
    )
    .transform((v) => v ?? null),
  buy_hold_period_days: z.coerce.number().int().min(0).max(365),
  abandoned_repair_days: z.coerce.number().int().min(1).max(3650),
  ofac_screening_enabled: z.boolean(),
  // patches/0160: remove deleted customers' ID files once retention ends.
  purge_deleted_customer_files: z.boolean(),
})

export type SaveComplianceState = {
  ok?: boolean
  error?: string
  fieldErrors?: Record<string, string>
}

/**
 * Owner-only: pick the jurisdiction + timezone and set the tenant's own
 * (stricter-or-equal) grace / hold / abandon periods. Values below the
 * statutory minimum are rejected here; the effective value is floored at
 * the statute everywhere else anyway (loadTenantRules / DB helpers).
 */
export async function saveComplianceSettingsAction(
  _prev: SaveComplianceState,
  formData: FormData,
): Promise<SaveComplianceState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId

  const { userId } = await requireRoleInTenant(tenantId, ['owner', 'chain_admin'])

  const parsed = schema.safeParse({
    jurisdiction_code: formData.get('jurisdiction_code'),
    timezone: formData.get('timezone'),
    grace_period_days: formData.get('grace_period_days'),
    loan_full_periods: formData.get('loan_full_periods'),
    buy_hold_period_days: formData.get('buy_hold_period_days'),
    abandoned_repair_days: formData.get('abandoned_repair_days'),
    ofac_screening_enabled: formData.get('ofac_screening_enabled') === 'on',
    purge_deleted_customer_files: formData.get('purge_deleted_customer_files') === 'on',
  })
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.')
      if (path) fieldErrors[path] = 'invalid'
    }
    return { fieldErrors }
  }
  const v = parsed.data

  const admin = createAdminClient()

  if (v.jurisdiction_code) {
    const { data: row } = await admin
      .from('jurisdictions')
      .select(JURISDICTION_COLUMNS)
      .eq('code', v.jurisdiction_code)
      .eq('is_active', true)
      .maybeSingle()
    if (!row) return { fieldErrors: { jurisdiction_code: 'invalid' } }
    const j = toJurisdiction(row)
    const fieldErrors: Record<string, string> = {}
    if (v.grace_period_days != null && v.grace_period_days < j.grace_days) {
      fieldErrors.grace_period_days = `below_statute:${j.grace_days}`
    }
    if (v.buy_hold_period_days < j.buy_hold_days) {
      fieldErrors.buy_hold_period_days = `below_statute:${j.buy_hold_days}`
    }
    if (
      j.repair_abandon_days != null &&
      v.abandoned_repair_days < j.repair_abandon_days
    ) {
      fieldErrors.abandoned_repair_days = `below_statute:${j.repair_abandon_days}`
    }
    // A shop may charge fewer full periods than its state allows, never more.
    if (v.loan_full_periods != null && v.loan_full_periods > j.charge_full_periods) {
      fieldErrors.loan_full_periods = `above_statute:${j.charge_full_periods}`
    }
    if (Object.keys(fieldErrors).length > 0) return { fieldErrors }
  } else if (v.loan_full_periods != null) {
    // No state on file: the charge runs by the day; there is nothing to pick.
    return { fieldErrors: { loan_full_periods: 'above_statute:0' } }
  }

  const { error: tErr } = await admin
    .from('tenants')
    .update({ jurisdiction_code: v.jurisdiction_code, timezone: v.timezone })
    .eq('id', tenantId)
  if (tErr) return { error: tErr.message }

  const { error: sErr } = await admin
    .from('settings')
    .update({
      grace_period_days: v.grace_period_days,
      loan_full_periods: v.loan_full_periods,
      buy_hold_period_days: v.buy_hold_period_days,
      abandoned_repair_days: v.abandoned_repair_days,
      ofac_screening_enabled: v.ofac_screening_enabled,
      purge_deleted_customer_files: v.purge_deleted_customer_files,
      updated_at: new Date().toISOString(),
    })
    .eq('tenant_id', tenantId)
  if (sErr) return { error: sErr.message }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: {
      jurisdiction_code: v.jurisdiction_code,
      timezone: v.timezone,
      grace_period_days: v.grace_period_days,
      loan_full_periods: v.loan_full_periods,
      buy_hold_period_days: v.buy_hold_period_days,
      abandoned_repair_days: v.abandoned_repair_days,
      ofac_screening_enabled: v.ofac_screening_enabled,
      purge_deleted_customer_files: v.purge_deleted_customer_files,
    },
  })

  revalidatePath('/settings/compliance')
  revalidatePath('/settings')
  revalidatePath('/pawn/new')
  // What every open ticket owes is figured with the shop's charge model.
  revalidatePath('/pawn', 'layout')
  revalidatePath('/dashboard')
  revalidatePath('/buy/new')
  return { ok: true }
}
