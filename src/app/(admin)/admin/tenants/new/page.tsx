import { requireSuperAdmin } from '@/lib/supabase/guards'
import NewTenantForm, { type ChainParentOption } from './form'

export default async function NewTenantPage(props: { searchParams: Promise<{ parent?: string }> }) {
  const { admin } = await requireSuperAdmin()

  // Pre-fetch chain_hq tenants so the parent picker is available without a
  // round-trip when the user picks tenant_type=shop.
  const { data: parents } = await admin
    .from('tenants')
    .select('id, name, dba')
    .eq('tenant_type', 'chain_hq')
    .eq('is_active', true)
    .is('deleted_at', null)
    .order('name')

  const parentOptions: ChainParentOption[] = (parents ?? []).map((p) => ({
    id: p.id,
    label: (p.dba || p.name) ?? '—',
  }))

  // "Add a branch" on Tenants opens this with the HQ picked (rule 51).
  const { parent } = await props.searchParams
  const initialParent = parentOptions.some((p) => p.id === parent) ? parent! : null
  return <NewTenantForm parentOptions={parentOptions} initialParent={initialParent} />
}
