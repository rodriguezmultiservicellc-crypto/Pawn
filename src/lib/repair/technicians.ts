/**
 * The people a repair ticket can be assigned to (and whose time shows on
 * My jobs): the tenant's active staff whose permissions include
 * 'repair.tickets' (patches/0191). Server only; the caller has already
 * resolved the tenant and checked the caller's permission.
 */

import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { shopMemberPermissions } from '@/lib/permissions/server'

export type TechnicianOption = { id: string; label: string }

/** Display name of a profile: full name, else email, else a short id. */
export function profileLabel(p: { id: string; full_name: string | null; email: string | null }): string {
  return p.full_name?.trim() || p.email || p.id.slice(0, 8)
}

export async function loadTechnicianOptions(
  supabase: SupabaseClient<Database>,
  tenantId: string,
): Promise<TechnicianOption[]> {
  // A failed read assigns nobody new (never more than people may hold).
  let members: Map<string, Set<string>>
  try {
    members = await shopMemberPermissions(tenantId)
  } catch {
    return []
  }
  const ids = [...members].filter(([, p]) => p.has('repair.tickets')).map(([id]) => id)
  if (ids.length === 0) return []
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, full_name, email')
    .in('id', ids)
  return (profiles ?? [])
    .map((p) => ({ id: p.id, label: profileLabel(p) }))
    .sort((a, b) => a.label.localeCompare(b.label))
}
