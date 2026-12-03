import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { loadShopRoles } from '@/lib/permissions/roles-server'
import RolesContent from './content'

/** /settings/roles — the shop's roles and what each can do (patches/0191). Owner / chain admin. */
export default async function RolesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') redirect('/settings')
  await requireOwner(ctx.tenantId)
  const roles = await loadShopRoles(ctx.tenantId)
  return <RolesContent roles={roles} />
}
