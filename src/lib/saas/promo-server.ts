import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import {
  promoApplies,
  promoSettingsFrom,
  promoState,
  type PromoSettings,
  type PromoState,
  type PromoStore,
} from './promo'

export type PromoView = {
  settings: PromoSettings
  store: PromoStore
  state: PromoState
  /** Pays promo prices right now (checkout, plan change). */
  applies: boolean
}

/** The promo setting (platform_settings 'promo'). A failed read throws. */
export async function loadPromoSettings(admin = createAdminClient()): Promise<PromoSettings> {
  const { data, error } = await admin.from('platform_settings').select('value').eq('key', 'promo').maybeSingle()
  if (error) throw new Error(`promo settings: ${error.message}`)
  return promoSettingsFrom(data?.value ?? null)
}

/** Where a store stands on the promo. A failed read throws (rule 53: it changes money). */
export async function loadPromo(tenantId: string, admin = createAdminClient()): Promise<PromoView> {
  const [settings, tenant] = await Promise.all([
    loadPromoSettings(admin),
    admin
      .from('tenants')
      .select('promo_price, promo_started_at, promo_review_capterra_at, promo_review_website_at, timezone')
      .eq('id', tenantId)
      .maybeSingle(),
  ])
  if (tenant.error) throw new Error(`promo store: ${tenant.error.message}`)
  if (!tenant.data) throw new Error('promo store: tenant not found')
  const store: PromoStore = {
    promo_price: tenant.data.promo_price,
    promo_started_at: tenant.data.promo_started_at,
    promo_review_capterra_at: tenant.data.promo_review_capterra_at,
    promo_review_website_at: tenant.data.promo_review_website_at,
  }
  const state = promoState(
    store,
    settings,
    todayInTimezone(tenant.data.timezone || 'America/New_York'),
    new Date().toISOString(),
  )
  return { settings, store, state, applies: promoApplies(state) }
}
