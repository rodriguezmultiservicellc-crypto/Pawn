import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { effectiveRules, toJurisdiction, type EffectiveRules } from './rules'

export const JURISDICTION_COLUMNS =
  'code, name, statute, default_timezone, rate_cap_monthly, rate_tiers, period_days, charge_full_periods, min_charge_cap, min_term_days, max_term_days, grace_days, grace_rolls_to_business_day, buy_hold_days, repair_abandon_days, record_retention_years, police_reporting_required, ticket_notices, ticket_backpage, verified_on, purchase_on_form'

/**
 * Resolve a tenant's jurisdiction + effective (statute-floored) rules.
 * Works with either the user-scoped client or the admin client (crons, PDF
 * renderers). The caller has already established who may act for `tenantId`.
 *
 * The shop's own numbers (`settings`) are ALWAYS read with the service role:
 * RLS lets only an owner / chain admin read that table (patches/0019), so
 * through a manager's or a clerk's client the row is simply not there — no
 * error — and every payoff they priced fell back to the state's numbers (two
 * full months in Florida where Eddy's Jewelers charges one). The four values
 * read here are how the shop charges, never a credential.
 *
 * Every read is checked. A failed read must not turn into "no jurisdiction,
 * no settings": that prices a loan by the day from day one and drops the
 * grace period (rule 18). It throws instead, so the screen shows an error and
 * no money is figured from made-up rules.
 */
export async function loadTenantRules(
  supabase: SupabaseClient<Database>,
  tenantId: string,
): Promise<EffectiveRules> {
  const [{ data: tenant, error: tenantError }, { data: settings, error: settingsError }] = await Promise.all([
    supabase
      .from('tenants')
      .select('jurisdiction_code, timezone')
      .eq('id', tenantId)
      .maybeSingle(),
    createAdminClient()
      .from('settings')
      .select('grace_period_days, buy_hold_period_days, abandoned_repair_days, loan_full_periods')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
  ])
  if (tenantError) throw new Error(`tenant_rules_failed: ${tenantError.message}`)
  if (settingsError) throw new Error(`tenant_rules_failed: ${settingsError.message}`)

  let jurisdiction = null
  if (tenant?.jurisdiction_code) {
    const { data: row, error: jurisdictionError } = await supabase
      .from('jurisdictions')
      .select(JURISDICTION_COLUMNS)
      .eq('code', tenant.jurisdiction_code)
      .maybeSingle()
    if (jurisdictionError) throw new Error(`tenant_rules_failed: ${jurisdictionError.message}`)
    if (!row) throw new Error(`tenant_rules_failed: jurisdiction ${tenant.jurisdiction_code} not found`)
    jurisdiction = toJurisdiction(row)
  }

  return effectiveRules({
    jurisdiction,
    timezone: tenant?.timezone ?? null,
    graceSetting: settings?.grace_period_days ?? null,
    buyHoldSetting: settings?.buy_hold_period_days ?? null,
    repairAbandonSetting: settings?.abandoned_repair_days ?? null,
    fullPeriodsSetting: settings?.loan_full_periods ?? null,
  })
}
