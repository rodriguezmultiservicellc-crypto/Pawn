import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { loadShopRoles } from '@/lib/permissions/roles-server'
import { loadStoreMenu } from '@/lib/nav/store-menu-server'
import { resolveMenuLayout } from '@/lib/nav/menu-layout'
import { roleMenuBlocks } from '@/lib/nav/role-menu'
import RolesContent from './content'

/** /settings/roles — the shop's roles, what each can do (patches/0191) and
 *  which side-menu links each sees (patches/0203). Owner / chain admin. */
export default async function RolesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') redirect('/settings')
  await requireOwner(ctx.tenantId)

  const [roles, { data: tenant, error }] = await Promise.all([
    loadShopRoles(ctx.tenantId),
    ctx.supabase
      .from('tenants')
      .select('has_pawn, has_repair, has_retail, has_firearms, has_clienteling, has_voice_answering, has_phone_system, has_shipping_labels, menu_hidden_links, menu_layout, store_type_id')
      .eq('id', ctx.tenantId)
      .maybeSingle(),
  ])
  if (error || !tenant) throw new Error(`roles_tenant_read: ${error?.message ?? 'missing'}`)
  // The store's menu as its staff see it: the owner picks, per role, out of that.
  const storeMenu = await loadStoreMenu(tenant)
  const layout = resolveMenuLayout(storeMenu.layout)
  const menuBlocks = roleMenuBlocks(layout, storeMenu.hidden, tenant)

  return <RolesContent roles={roles} menuBlocks={menuBlocks} menuLabels={layout.labels} />
}
