import { requireSuperAdmin } from '@/lib/supabase/guards'
import { loadAdminTenantList } from '@/lib/admin/tenants-server'
import TenantsContent from './content'

type SearchParams = Promise<{
  type?: string
  /** ?view=deleted: the soft-deleted stores (patches/0200). */
  view?: string
  created?: string
  license?: string
  name?: string
}>

/**
 * /admin/tenants — every store (Eddy, 2026-12-04, modeled on Luna Azul's
 * Agencies list): tabs by store type (?type=<id> | none), search, Active /
 * Disabled, chains folded under their HQ. Each store opens its own page,
 * /admin/tenants/<id>.
 */
export default async function AdminTenantsPage(props: { searchParams: SearchParams }) {
  await requireSuperAdmin()
  const params = await props.searchParams
  const { rows, storeTypes, deleted } = await loadAdminTenantList()

  const tab = params.type === 'none' || storeTypes.some((s) => s.id === params.type) ? (params.type as string) : 'all'
  const flash =
    params.created && params.license && params.name
      ? { tenantId: params.created, licenseKey: params.license, tenantName: params.name }
      : null

  return (
    <TenantsContent
      rows={rows}
      storeTypes={storeTypes}
      tab={tab}
      flash={flash}
      deleted={deleted}
      showDeleted={params.view === 'deleted'}
    />
  )
}
