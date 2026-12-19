import { notFound } from 'next/navigation'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { cleanHiddenLinks } from '@/lib/nav/menu-links'
import { resolveMenuLayout } from '@/lib/nav/menu-layout'
import { loadStoreMenu } from '@/lib/nav/store-menu-server'
import { resolveMenuStyle } from '@/lib/nav/menu-style'
import TenantMenuContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin/tenants/[id]/menu — the store's side menu, WYSIWYG (patches/0178-
 * 0180): its store type, or its own layout + hidden links next to the real
 * sidebar. Superadmin only. Display only: the modules, the roles and RLS
 * stay the gates.
 */
export default async function AdminTenantMenuPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const { admin } = await requireSuperAdmin()
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()

  const [{ data: tenant }, { data: types }, { data: settings }] = await Promise.all([
    admin
      .from('tenants')
      .select(
        'id, name, dba, tenant_type, parent_tenant_id, has_pawn, has_repair, has_retail, has_firearms, has_clienteling, has_voice_answering, has_phone_system, has_shipping_labels, menu_hidden_links, menu_layout, store_type_id, settings_hidden_cards, menu_style',
      )
      .eq('id', id)
      .maybeSingle(),
    admin.from('store_types').select('id, name').is('deleted_at', null).order('name'),
    admin.from('settings').select('consignment_enabled').eq('tenant_id', id).maybeSingle(),
  ])
  if (!tenant) notFound()

  // What the store shows today: its type's menu while it has one.
  const menu = await loadStoreMenu(tenant)

  return (
    <TenantMenuContent
      tenantId={tenant.id}
      tenantName={tenant.dba?.trim() || tenant.name}
      modules={{
        has_pawn: tenant.has_pawn,
        has_repair: tenant.has_repair,
        has_retail: tenant.has_retail,
        has_firearms: tenant.has_firearms,
        has_clienteling: tenant.has_clienteling,
        has_voice_answering: tenant.has_voice_answering,
        has_phone_system: tenant.has_phone_system,
        has_shipping_labels: tenant.has_shipping_labels,
      }}
      previewTenant={{ tenant_type: tenant.tenant_type, parent_tenant_id: tenant.parent_tenant_id }}
      consignmentEnabled={settings?.consignment_enabled === true}
      storeTypes={types ?? []}
      storeType={menu.storeType}
      hidden={menu.storeType ? menu.hidden : cleanHiddenLinks(tenant.menu_hidden_links)}
      layout={resolveMenuLayout(menu.layout)}
      hiddenCards={menu.hiddenCards}
      menuStyle={resolveMenuStyle(menu.style)}
    />
  )
}
