import { notFound } from 'next/navigation'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { cleanHiddenLinks } from '@/lib/nav/menu-links'
import { resolveMenuLayout } from '@/lib/nav/menu-layout'
import { cleanHiddenCards } from '@/lib/settings/hub-cards'
import { resolveMenuStyle } from '@/lib/nav/menu-style'
import StoreTypeMenuContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin/store-types/[id] — a store type's side menu, WYSIWYG
 * (patches/0180). Every store of the type shows it. Superadmin only.
 */
export default async function AdminStoreTypeMenuPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const { admin } = await requireSuperAdmin()
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()

  const [{ data: type }, { data: stores }] = await Promise.all([
    admin
      .from('store_types')
      .select('id, name, description, menu_hidden_links, menu_layout, settings_hidden_cards, menu_style')
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle(),
    admin.from('tenants').select('name, dba').eq('store_type_id', id).is('deleted_at', null).order('name'),
  ])
  if (!type) notFound()

  return (
    <StoreTypeMenuContent
      typeId={type.id}
      typeName={type.name}
      description={type.description}
      stores={(stores ?? []).map((s) => s.dba?.trim() || s.name)}
      hidden={cleanHiddenLinks(type.menu_hidden_links)}
      layout={resolveMenuLayout(type.menu_layout)}
      hiddenCards={cleanHiddenCards(type.settings_hidden_cards)}
      menuStyle={resolveMenuStyle(type.menu_style)}
    />
  )
}
