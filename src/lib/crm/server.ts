import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows } from '@/lib/reports/all-rows'
import { leadStats, type ActivityLite, type CrmActivityKind, type LeadStats } from './model'

/**
 * Sales CRM reads (patches/0171). Callers check requireSuperAdmin / the
 * admin layout first; the tables have RLS on with no policy.
 */

export type CrmOwner = { id: string; name: string }

/** Who can own a lead: the platform's superadmins. */
export async function loadCrmOwners(): Promise<CrmOwner[]> {
  const { data } = await createAdminClient()
    .from('profiles')
    .select('id, full_name, email')
    .eq('role', 'superadmin')
    .order('full_name')
  return (data ?? []).map((p) => ({ id: p.id, name: p.full_name?.trim() || p.email || p.id.slice(0, 8) }))
}

export type CrmLeadRow = {
  id: string
  sunbiz_lead_id: string | null
  company_name: string
  contact_name: string | null
  phone: string | null
  email: string | null
  city: string | null
  zip: string | null
  source: string
  stage: string
  stage_changed_at: string
  priority: string
  owner_id: string | null
  estimated_value: number | null
  expected_close_date: string | null
  next_follow_up_at: string | null
  won_at: string | null
  won_amount: number | null
  do_not_contact: boolean
  tags: string[]
  created_at: string
  stats: LeadStats
}

/** Every CRM lead (not deleted) with its activity counts. */
export async function loadCrmLeads(): Promise<CrmLeadRow[]> {
  const admin = createAdminClient()
  const leads = await allRows<Omit<CrmLeadRow, 'stats' | 'estimated_value' | 'won_amount'> & {
    estimated_value: number | string | null
    won_amount: number | string | null
  }>('crm_leads', (from, to) =>
    admin
      .from('crm_leads')
      .select(
        'id, sunbiz_lead_id, company_name, contact_name, phone, email, city, zip, source, stage, stage_changed_at, priority, owner_id, estimated_value, expected_close_date, next_follow_up_at, won_at, won_amount, do_not_contact, tags, created_at',
      )
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to),
  )
  const acts = await allRows<ActivityLite & { lead_id: string }>('crm_activities', (from, to) =>
    admin
      .from('crm_activities')
      .select('lead_id, kind, occurred_at, deleted_at')
      .is('deleted_at', null)
      .order('id')
      .range(from, to),
  )
  const byLead = new Map<string, ActivityLite[]>()
  for (const a of acts) {
    const list = byLead.get(a.lead_id) ?? []
    list.push({ kind: a.kind as CrmActivityKind, occurred_at: a.occurred_at })
    byLead.set(a.lead_id, list)
  }
  return leads.map((l) => ({
    ...l,
    estimated_value: l.estimated_value == null ? null : Number(l.estimated_value),
    won_amount: l.won_amount == null ? null : Number(l.won_amount),
    stats: leadStats(byLead.get(l.id) ?? []),
  }))
}
