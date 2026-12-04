import { requireSuperAdmin } from '@/lib/supabase/guards'
import StoreTypesContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin/store-types — the store types / profiles (patches/0180). A type
 * carries a side menu today; every store of the type shows it. Superadmin
 * only.
 */
export default async function AdminStoreTypesPage() {
  const { admin } = await requireSuperAdmin()
  const [{ data: types }, { data: stores }] = await Promise.all([
    admin.from('store_types').select('id, name, description').is('deleted_at', null).order('name'),
    admin.from('tenants').select('id, name, dba, store_type_id').not('store_type_id', 'is', null).is('deleted_at', null).order('name'),
  ])

  const byType = new Map<string, string[]>()
  for (const s of stores ?? []) {
    if (!s.store_type_id) continue
    const list = byType.get(s.store_type_id) ?? []
    list.push(s.dba?.trim() || s.name)
    byType.set(s.store_type_id, list)
  }

  return (
    <StoreTypesContent
      types={(types ?? []).map((t) => ({ ...t, stores: byType.get(t.id) ?? [] }))}
    />
  )
}
