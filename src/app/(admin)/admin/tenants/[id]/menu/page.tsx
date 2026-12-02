import { notFound } from 'next/navigation'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { cleanHiddenLinks } from '@/lib/nav/menu-links'
import TenantMenuContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin/tenants/[id]/menu — which links this store's side menu shows
 * (patches/0178). Superadmin only. Display only: the modules, the roles and
 * RLS stay the gates.
 */
export default async function AdminTenantMenuPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const { admin } = await requireSuperAdmin()
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()

  const { data: tenant } = await admin
    .from('tenants')
    .select('id, name, dba, has_pawn, has_repair, has_retail, has_firearms, menu_hidden_links')
    .eq('id', id)
    .maybeSingle()
  if (!tenant) notFound()

  return (
    <TenantMenuContent
      tenantId={tenant.id}
      tenantName={tenant.dba?.trim() || tenant.name}
      modules={{
        has_pawn: tenant.has_pawn,
        has_repair: tenant.has_repair,
        has_retail: tenant.has_retail,
        has_firearms: tenant.has_firearms,
      }}
      initialHidden={cleanHiddenLinks(tenant.menu_hidden_links)}
    />
  )
}
