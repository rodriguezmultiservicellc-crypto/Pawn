import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { cleanHiddenLinks } from './menu-links'

/**
 * Which side menu a store shows (patches/0178-0180): its store type's menu
 * while it has a type, else its own. Uses the service role (store_types has
 * RLS on with no policy), so callers MUST have checked the person first —
 * staff at that store (staff layout) or the superadmin (admin pages).
 * Display only, never a permission.
 */
export type StoreMenu = {
  hidden: string[]
  /** As stored; the Sidebar / editor resolve it (resolveMenuLayout). */
  layout: unknown
  storeType: { id: string; name: string } | null
}

export async function loadStoreMenu(tenant: {
  store_type_id: string | null
  menu_hidden_links: string[] | null
  menu_layout: unknown
}): Promise<StoreMenu> {
  if (tenant.store_type_id) {
    const { data: type, error } = await createAdminClient()
      .from('store_types')
      .select('id, name, menu_hidden_links, menu_layout')
      .eq('id', tenant.store_type_id)
      .is('deleted_at', null)
      .maybeSingle()
    if (error) console.error('[store-menu] store type read failed', error.message)
    if (type) {
      return {
        hidden: cleanHiddenLinks(type.menu_hidden_links),
        layout: type.menu_layout,
        storeType: { id: type.id, name: type.name },
      }
    }
  }
  return {
    hidden: cleanHiddenLinks(tenant.menu_hidden_links),
    layout: tenant.menu_layout,
    storeType: null,
  }
}
