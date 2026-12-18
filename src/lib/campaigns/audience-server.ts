import 'server-only'

/**
 * Who a campaign goes to (patches/0310, rule 83): the store's customers the
 * filters keep, each through audienceVerdict → messageBlock('sms', …), one
 * per phone, ≤ AUDIENCE_MAX. Read with the service role AFTER the caller's
 * permission check, always filtered to the store, every list paged past the
 * API's 1,000 rows (allRows). A failed read throws — never an empty list.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { buildAudience, type AudienceCustomer, type AudienceFilter, type AudienceResult } from './model'

type CustomerRow = {
  id: string
  phone: string | null
  email: string | null
  language: string | null
  text_consent: string
  marketing_opt_in: boolean
  is_banned: boolean
  comm_preference: string | null
  date_of_birth: string | null
  salesperson_id: string | null
}

async function customerIdsOf(what: string, page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Set<string>> {
  const rows = await allRows<{ customer_id: string | null }>(what, page)
  return new Set(rows.map((r) => r.customer_id).filter((x): x is string => !!x))
}

export async function buildCampaignAudience(tenantId: string, filter: AudienceFilter): Promise<AudienceResult & { considered: number }> {
  const admin = createAdminClient()

  const customers = await allRows<CustomerRow>('campaign_customers', (from, to) => {
    let q = admin
      .from('customers')
      .select('id, phone, email, language, text_consent, marketing_opt_in, is_banned, comm_preference, date_of_birth, salesperson_id')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .is('merged_into_id', null)
    if (filter.language !== 'all') q = q.eq('language', filter.language)
    if (filter.salesperson === 'none') q = q.is('salesperson_id', null)
    else if (filter.salesperson !== 'any') q = q.eq('salesperson_id', filter.salesperson)
    return q.order('created_at').order('id').range(from, to)
  })

  let keep = customers
  if (filter.birthdayMonth != null) {
    const m = filter.birthdayMonth
    keep = keep.filter((c) => c.date_of_birth != null && Number(c.date_of_birth.slice(5, 7)) === m)
  }
  if (filter.lastPurchase !== 'any') {
    const since = new Date(Date.now() - filter.lastPurchaseDays * 86_400_000).toISOString()
    const buyers = await customerIdsOf('campaign_buyers', (from, to) =>
      admin
        .from('sales')
        .select('customer_id')
        .eq('tenant_id', tenantId)
        .in('status', ['completed', 'partial_returned'])
        .gte('completed_at', since)
        .not('customer_id', 'is', null)
        .order('id')
        .range(from, to),
    )
    keep = keep.filter((c) => (filter.lastPurchase === 'within' ? buyers.has(c.id) : !buyers.has(c.id)))
  }
  if (filter.pawnCustomers) {
    const pawners = await customerIdsOf('campaign_pawners', (from, to) =>
      admin.from('loans').select('customer_id').eq('tenant_id', tenantId).is('deleted_at', null).order('id').range(from, to),
    )
    keep = keep.filter((c) => pawners.has(c.id))
  }
  if (filter.openLayaway) {
    const open = await customerIdsOf('campaign_layaways', (from, to) =>
      admin.from('layaways').select('customer_id').eq('tenant_id', tenantId).eq('status', 'active').order('id').range(from, to),
    )
    keep = keep.filter((c) => open.has(c.id))
  }

  // "Do not contact for sales" (customer_preferences.no_followups).
  const noFollow = new Set<string>()
  for (const ids of chunks(keep.map((c) => c.id))) {
    const { data, error } = await admin
      .from('customer_preferences')
      .select('customer_id')
      .eq('tenant_id', tenantId)
      .eq('no_followups', true)
      .in('customer_id', ids)
    if (error) throw new Error(`campaign_preferences_failed: ${error.message}`)
    for (const p of data ?? []) noFollow.add(p.customer_id)
  }

  // Phones an excluded earlier campaign already texted.
  const alreadySent = new Set<string>()
  if (filter.excludeCampaigns.length) {
    const rows = await allRows<{ phone_key: string }>('campaign_sent_phones', (from, to) =>
      admin
        .from('text_campaign_recipients')
        .select('phone_key')
        .eq('tenant_id', tenantId)
        .in('campaign_id', filter.excludeCampaigns)
        .in('status', ['sent', 'unknown'])
        .order('id')
        .range(from, to),
    )
    for (const r of rows) alreadySent.add(r.phone_key)
  }

  const facts: AudienceCustomer[] = keep.map((c) => ({
    id: c.id,
    phone: c.phone,
    language: c.language,
    noFollowups: noFollow.has(c.id),
    isBanned: c.is_banned,
    commPreference: c.comm_preference,
    marketingOptIn: c.marketing_opt_in,
    textConsent: c.text_consent,
    hasPhone: !!c.phone,
    hasEmail: !!c.email,
  }))
  return { ...buildAudience(facts, alreadySent), considered: facts.length }
}
