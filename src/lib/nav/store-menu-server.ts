import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { cleanHiddenLinks } from './menu-links'
import { cleanHiddenCards } from '@/lib/settings/hub-cards'

/**
 * Which side menu a store shows (patches/0178-0180) — and which Settings
 * page cards (patches/0230): its store type's while it has a type, else its
 * own. Uses the service role (store_types has
 * RLS on with no policy), so callers MUST have checked the person first —
 * staff at that store (staff layout) or the superadmin (admin pages).
 * Display only, never a permission.
 */
export type StoreMenu = {
  hidden: string[]
  /** As stored; the Sidebar / editor resolve it (resolveMenuLayout). */
  layout: unknown
  storeType: { id: string; name: string } | null
  /** Settings page cards unticked (lib/settings/hub-cards). */
  hiddenCards: string[]
  /** Menu colors + font as stored (patches/0231); the Sidebar resolves it. */
  style: unknown
}

export async function loadStoreMenu(tenant: {
  store_type_id: string | null
  menu_hidden_links: string[] | null
  menu_layout: unknown
  settings_hidden_cards?: string[] | null
  menu_style?: unknown
}): Promise<StoreMenu> {
  if (tenant.store_type_id) {
    const { data: type, error } = await createAdminClient()
      .from('store_types')
      .select('id, name, menu_hidden_links, menu_layout, settings_hidden_cards, menu_style')
      .eq('id', tenant.store_type_id)
      .is('deleted_at', null)
      .maybeSingle()
    if (error) console.error('[store-menu] store type read failed', error.message)
    if (type) {
      return {
        hidden: cleanHiddenLinks(type.menu_hidden_links),
        layout: type.menu_layout,
        storeType: { id: type.id, name: type.name },
        hiddenCards: cleanHiddenCards(type.settings_hidden_cards),
        style: type.menu_style,
      }
    }
  }
  return {
    hidden: cleanHiddenLinks(tenant.menu_hidden_links),
    layout: tenant.menu_layout,
    storeType: null,
    hiddenCards: cleanHiddenCards(tenant.settings_hidden_cards),
    style: tenant.menu_style ?? null,
  }
}
