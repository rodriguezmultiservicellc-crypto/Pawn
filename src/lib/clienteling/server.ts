import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { shopMemberPermissions } from '@/lib/permissions/server'
import { clientelingStaffIds, type CleanPreferences, type DateKind, type MemberRow, type SalespersonHow } from './model'

/**
 * The Sales CRM's server side (patches/0241). Its tables have RLS on and NO
 * policy: every function here uses the service role and is called ONLY after
 * the caller checked 'clienteling.use' (requirePermission / ctx.can) and that
 * the store has the CRM on.
 */

/** tenants.has_clienteling. A failed read counts as OFF. */
export async function clientelingOn(tenantId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select('has_clienteling')
    .eq('id', tenantId)
    .maybeSingle()
  if (error) {
    console.error('[clienteling] switch not read', error.message)
    return false
  }
  return data?.has_clienteling === true
}

export type StaffOption = { id: string; name: string }

/** Display names by user id (profiles): full name, else username, else email. */
export async function namesOf(ids: ReadonlyArray<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (ids.length === 0) return out
  const { data } = await createAdminClient().from('profiles').select('id, full_name, username, email').in('id', [...ids])
  for (const p of data ?? []) out.set(p.id, p.full_name || p.username || p.email || '—')
  return out
}

/**
 * The people a customer or a follow-up can be given to: this store's active
 * staff who can use the Sales CRM themselves ('clienteling.use') — never a
 * phone locked to quick intake — and the active chain admins of the store's
 * HQ. The rule is `clientelingStaffIds` (./model), the mirror of the
 * database's clienteling_is_staff(): change one, change the other.
 * A failed read throws.
 */
export async function loadStaffOptions(tenantId: string): Promise<StaffOption[]> {
  const admin = createAdminClient()
  const [store, tenant, permissions] = await Promise.all([
    admin.from('user_tenants').select('user_id, role, quick_intake_only').eq('tenant_id', tenantId).eq('is_active', true),
    admin.from('tenants').select('parent_tenant_id').eq('id', tenantId).maybeSingle(),
    shopMemberPermissions(tenantId),
  ])
  if (store.error) throw new Error(`clienteling staff: not read (${store.error.message})`)
  if (tenant.error) throw new Error(`clienteling staff: the store was not read (${tenant.error.message})`)
  let hq: MemberRow[] = []
  if (tenant.data?.parent_tenant_id) {
    const r = await admin
      .from('user_tenants')
      .select('user_id, role, quick_intake_only')
      .eq('tenant_id', tenant.data.parent_tenant_id)
      .eq('role', 'chain_admin')
      .eq('is_active', true)
    if (r.error) throw new Error(`clienteling staff: the chain admins were not read (${r.error.message})`)
    hq = r.data ?? []
  }
  const ids = clientelingStaffIds({
    store: store.data ?? [],
    hq,
    canUse: (id) => permissions.get(id)?.has('clienteling.use') === true,
  })
  const names = await namesOf(ids)
  return ids
    .map((id) => ({ id, name: names.get(id) ?? '—' }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export type CrmDate = { id: string; kind: DateKind; label: string | null; month: number; day: number; year: number | null }
export type CrmEvent = { id: string; how: SalespersonHow; from: string | null; to: string | null; by: string | null; reason: string | null; created_at: string }

export type CustomerCrm = {
  salesperson: { id: string; name: string; since: string | null } | null
  preferences: CleanPreferences
  dates: CrmDate[]
  history: CrmEvent[]
  /** Customers merged into this one (their notes show on this page too). */
  mergedIds: string[]
}

const NO_PREFERENCES: CleanPreferences = {
  ring_size: null,
  partner_name: null,
  partner_ring_size: null,
  metals: [],
  style_notes: null,
  budget_min: null,
  budget_max: null,
  no_followups: false,
}

/**
 * Every record merged into this customer — directly, or into a record that
 * was itself merged into it later (A into B, then B into C: both are C's).
 */
export async function mergedCustomerIds(tenantId: string, customerId: string): Promise<string[]> {
  const admin = createAdminClient()
  const found: string[] = []
  let frontier = [customerId]
  for (let hop = 0; hop < 10 && frontier.length > 0; hop++) {
    const { data, error } = await admin.from('customers').select('id').eq('tenant_id', tenantId).in('merged_into_id', frontier)
    if (error) throw new Error(`clienteling merged records: not read (${error.message})`)
    frontier = (data ?? []).map((m) => m.id).filter((id) => id !== customerId && !found.includes(id))
    found.push(...frontier)
  }
  return found
}

/** Everything the customer's Sales CRM page shows. Throws when a read fails. */
export async function loadCustomerCrm(tenantId: string, customerId: string): Promise<CustomerCrm> {
  const admin = createAdminClient()
  const [cust, prefs, dates, events, mergedIds] = await Promise.all([
    admin.from('customers').select('salesperson_id, salesperson_assigned_at').eq('id', customerId).eq('tenant_id', tenantId).maybeSingle(),
    admin.from('customer_preferences').select('ring_size, partner_name, partner_ring_size, metals, style_notes, budget_min, budget_max, no_followups').eq('customer_id', customerId).eq('tenant_id', tenantId).maybeSingle(),
    admin.from('customer_dates').select('id, kind, label, month, day, year').eq('tenant_id', tenantId).eq('customer_id', customerId).is('deleted_at', null).order('month').order('day'),
    admin.from('customer_salesperson_events').select('id, how, from_user, to_user, by_user, reason, created_at').eq('tenant_id', tenantId).eq('customer_id', customerId).order('created_at', { ascending: false }).limit(20),
    mergedCustomerIds(tenantId, customerId),
  ])
  for (const r of [cust, prefs, dates, events]) {
    if (r.error) throw new Error(`clienteling customer: not read (${r.error.message})`)
  }

  const people = new Set<string>()
  if (cust.data?.salesperson_id) people.add(cust.data.salesperson_id)
  for (const e of events.data ?? []) for (const id of [e.from_user, e.to_user, e.by_user]) if (id) people.add(id)
  const names = await namesOf([...people])
  const name = (id: string | null) => (id ? names.get(id) ?? '—' : null)

  const p = prefs.data
  return {
    salesperson: cust.data?.salesperson_id
      ? { id: cust.data.salesperson_id, name: name(cust.data.salesperson_id) ?? '—', since: cust.data.salesperson_assigned_at }
      : null,
    preferences: p
      ? {
          ring_size: p.ring_size,
          partner_name: p.partner_name,
          partner_ring_size: p.partner_ring_size,
          metals: (p.metals ?? []) as CleanPreferences['metals'],
          style_notes: p.style_notes,
          budget_min: p.budget_min == null ? null : Number(p.budget_min),
          budget_max: p.budget_max == null ? null : Number(p.budget_max),
          no_followups: p.no_followups,
        }
      : NO_PREFERENCES,
    dates: (dates.data ?? []).map((d) => ({ id: d.id, kind: d.kind as DateKind, label: d.label, month: d.month, day: d.day, year: d.year })),
    history: (events.data ?? []).map((e) => ({
      id: e.id,
      how: e.how as SalespersonHow,
      from: name(e.from_user),
      to: name(e.to_user),
      by: name(e.by_user),
      reason: e.reason,
      created_at: e.created_at,
    })),
    mergedIds,
  }
}

/** One row per customer: insert or replace. The caller checked the customer is in the store. */
export async function saveCustomerPreferences(args: {
  tenantId: string
  customerId: string
  userId: string
  value: CleanPreferences
}): Promise<{ ok: true } | { ok: false }> {
  const { error } = await createAdminClient()
    .from('customer_preferences')
    .upsert(
      {
        customer_id: args.customerId,
        tenant_id: args.tenantId,
        ...args.value,
        updated_by: args.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'customer_id' },
    )
  if (error) {
    console.error('[clienteling] preferences not saved', error.message)
    return { ok: false }
  }
  return { ok: true }
}
