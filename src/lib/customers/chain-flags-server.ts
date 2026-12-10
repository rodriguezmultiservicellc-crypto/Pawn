/**
 * Chain warnings on the server (patches/0224). The three tables have RLS on
 * and NO policy: everything here uses the service role, so every caller
 * checks the person first (rule 10). A store sees another store's customer
 * data ONLY as an approved flag's frozen identity + reason, and only inside
 * its own chain.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { customerMatchKeys, flagMatches } from '@/lib/customers/chain-flags'

/** The chain (its HQ tenant) a store belongs to; null for a standalone store. */
export async function chainOf(tenantId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select('parent_tenant_id, tenant_type')
    .eq('id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`chain_read: ${error.message}`)
  return data?.tenant_type === 'shop' && data.parent_tenant_id ? data.parent_tenant_id : null
}

export type ChainFlagView = {
  id: string
  reason: string
  status: 'pending' | 'approved' | 'rejected' | 'revoked'
  full_name: string
  source_store: string
  source_tenant_id: string
  flagged_by_name: string | null
  created_at: string
  review_notes: string | null
  /** This store marked it seen for this customer. */
  acknowledged: boolean
  /** This store has a review request open on it. */
  review_requested: boolean
}

const FLAG_COLS =
  'id, reason, status, full_name, source_tenant_id, source_customer_id, flagged_by, created_at, review_notes, id_number, phone, email'

type FlagRow = {
  id: string
  reason: string
  status: string
  full_name: string
  source_tenant_id: string
  source_customer_id: string | null
  flagged_by: string
  created_at: string
  review_notes: string | null
  id_number: string | null
  phone: string | null
  email: string | null
}

async function namesOf(tenantIds: string[], userIds: string[]) {
  const admin = createAdminClient()
  const [{ data: stores }, { data: people }] = await Promise.all([
    tenantIds.length ? admin.from('tenants').select('id, name, dba').in('id', tenantIds) : Promise.resolve({ data: [] }),
    userIds.length
      ? admin.from('profiles').select('id, full_name, username, email').in('id', userIds)
      : Promise.resolve({ data: [] }),
  ])
  return {
    store: new Map((stores ?? []).map((s) => [s.id, s.dba || s.name])),
    person: new Map((people ?? []).map((p) => [p.id, p.full_name || p.username || p.email || null])),
  }
}

/** Shape rows for a store: names, its acks for this customer, its open review requests. */
export async function viewFlags(rows: FlagRow[], tenantId: string, customerId: string | null): Promise<ChainFlagView[]> {
  if (rows.length === 0) return []
  const admin = createAdminClient()
  const ids = rows.map((r) => r.id)
  const [names, { data: acks }, { data: reviews }] = await Promise.all([
    namesOf([...new Set(rows.map((r) => r.source_tenant_id))], [...new Set(rows.map((r) => r.flagged_by))]),
    customerId
      ? admin
          .from('chain_customer_flag_acks')
          .select('flag_id')
          .eq('tenant_id', tenantId)
          .eq('customer_id', customerId)
          .in('flag_id', ids)
      : Promise.resolve({ data: [] }),
    admin
      .from('chain_customer_flag_reviews')
      .select('flag_id')
      .eq('requesting_tenant_id', tenantId)
      .eq('status', 'pending')
      .in('flag_id', ids),
  ])
  const acked = new Set((acks ?? []).map((a) => a.flag_id))
  const asked = new Set((reviews ?? []).map((r) => r.flag_id))
  return rows.map((r) => ({
    id: r.id,
    reason: r.reason,
    status: r.status as ChainFlagView['status'],
    full_name: r.full_name,
    source_store: names.store.get(r.source_tenant_id) ?? '—',
    source_tenant_id: r.source_tenant_id,
    flagged_by_name: names.person.get(r.flagged_by) ?? null,
    created_at: r.created_at,
    review_notes: r.review_notes,
    acknowledged: acked.has(r.id),
    review_requested: asked.has(r.id),
  }))
}

/**
 * The chain warnings on a customer of this store: APPROVED flags of its chain
 * that match the customer (ID, either phone, email), plus the flags this
 * store filed on this customer that are still pending or were rejected (so
 * the clerk sees where they stand). A failed read throws — never "no flags".
 */
export async function chainFlagsForCustomer(
  tenantId: string,
  customerId: string,
): Promise<{ chainId: string | null; approved: ChainFlagView[]; filedHere: ChainFlagView[] }> {
  const chainId = await chainOf(tenantId)
  if (!chainId) return { chainId: null, approved: [], filedHere: [] }
  const admin = createAdminClient()
  const { data: c, error: cErr } = await admin
    .from('customers')
    .select('id_number, phone, phone_alt, email')
    .eq('tenant_id', tenantId)
    .eq('id', customerId)
    .maybeSingle()
  if (cErr) throw new Error(`chain_flag_customer_read: ${cErr.message}`)
  if (!c) return { chainId, approved: [], filedHere: [] }
  const keys = customerMatchKeys(c)

  const approvedBy = async (col: 'id_number' | 'phone' | 'email', values: string[]) => {
    if (values.length === 0) return [] as FlagRow[]
    const { data, error } = await admin
      .from('chain_customer_flags')
      .select(FLAG_COLS)
      .eq('chain_id', chainId)
      .eq('status', 'approved')
      .in(col, values)
    if (error) throw new Error(`chain_flags_read: ${error.message}`)
    return (data ?? []) as FlagRow[]
  }
  const [byId, byPhone, byEmail, mine] = await Promise.all([
    approvedBy('id_number', keys.ids),
    approvedBy('phone', keys.phones),
    approvedBy('email', keys.emails),
    admin
      .from('chain_customer_flags')
      .select(FLAG_COLS)
      .eq('chain_id', chainId)
      .eq('source_tenant_id', tenantId)
      .eq('source_customer_id', customerId)
      .in('status', ['pending', 'rejected'])
      .order('created_at', { ascending: false }),
  ])
  if (mine.error) throw new Error(`chain_flags_read: ${mine.error.message}`)
  const seen = new Map<string, FlagRow>()
  for (const r of [...byId, ...byPhone, ...byEmail]) if (flagMatches(r, keys)) seen.set(r.id, r)
  const approved = [...seen.values()].sort((a, b) => b.created_at.localeCompare(a.created_at))
  return {
    chainId,
    approved: await viewFlags(approved, tenantId, customerId),
    filedHere: await viewFlags((mine.data ?? []) as FlagRow[], tenantId, customerId),
  }
}

export { FLAG_COLS }
export type { FlagRow }
