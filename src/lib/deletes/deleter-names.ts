// Names for the "By" column of the Deleted lists. Staff RLS on profiles
// shows only one's own row, so this reads with the admin client — callers
// check 'inventory.delete' / 'customers.delete' first.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

export async function deleterNames(
  admin: SupabaseClient<Database>,
  ids: ReadonlyArray<string | null>,
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))]
  if (unique.length === 0) return new Map()
  const { data } = await admin.from('profiles').select('id, full_name, email').in('id', unique)
  return new Map((data ?? []).map((p) => [p.id, p.full_name || p.email || '—']))
}
