import 'server-only'

/**
 * The store's working staff for commissions and the time clock: active,
 * not a portal customer, not a phone locked to quick intake — the same rule
 * as the database's timeclock_is_staff (patches/0330). Change both.
 * Service role: the caller checked its permission first.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { chunks } from '@/lib/reports/all-rows'

export type StaffPerson = { id: string; name: string }

/** Display names by user id: full name, else username, else email. */
export async function namesById(ids: ReadonlyArray<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const part of chunks([...new Set(ids)], 100)) {
    const { data } = await createAdminClient().from('profiles').select('id, full_name, username, email').in('id', part)
    for (const p of data ?? []) out.set(p.id, p.full_name || p.username || p.email || '—')
  }
  return out
}

export async function loadActiveStaff(tenantId: string): Promise<StaffPerson[]> {
  const { data, error } = await createAdminClient()
    .from('user_tenants')
    .select('user_id, role, quick_intake_only')
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
  if (error) throw new Error(`staff: not read (${error.message})`)
  const ids = (data ?? []).filter((m) => m.role !== 'client' && !m.quick_intake_only).map((m) => m.user_id)
  const names = await namesById(ids)
  return ids.map((id) => ({ id, name: names.get(id) ?? '—' })).sort((a, b) => a.name.localeCompare(b.name))
}
