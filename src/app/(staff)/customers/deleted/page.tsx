// Deleted customers (patches/0159) — owner / chain_admin / manager. Restore
// here; a merged customer cannot be restored (their records live on the
// customer they were merged into).
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { canManageDeletes } from '@/lib/deletes/rules'
import { customerSearchFilters } from '@/lib/customers/search'
import { DeletedList, type DeletedRow } from '@/components/deletes/DeletedList'
import { restoreCustomerAction } from '../[id]/actions'
import { deleterNames } from '@/lib/deletes/deleter-names'

export default async function DeletedCustomersPage(props: {
  searchParams: Promise<{ q?: string }>
}) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!canManageDeletes(ctx.tenantRole)) redirect('/customers')

  const q = ((await props.searchParams).q ?? '').trim()
  let query = ctx.supabase
    .from('customers')
    .select('id, first_name, last_name, phone, deleted_at, deleted_by, deleted_reason, merged_into_id')
    .eq('tenant_id', ctx.tenantId)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
    .limit(200)
  for (const f of customerSearchFilters(q, ['first_name', 'last_name', 'phone', 'id_number'])) {
    query = query.or(f)
  }
  const { data } = await query
  const customers = data ?? []
  const names = await deleterNames(createAdminClient(), customers.map((c) => c.deleted_by))

  const rows: DeletedRow[] = customers.map((c) => ({
    id: c.id,
    primary: `${c.first_name} ${c.last_name}`.trim(),
    secondary: c.phone,
    deletedAt: c.deleted_at as string,
    deletedBy: c.deleted_by ? (names.get(c.deleted_by) ?? null) : null,
    // A merge deletes the losing record without a reason code.
    reason: c.deleted_reason ?? (c.merged_into_id ? 'merged' : null),
  }))

  return (
    <DeletedList
      kind="customer"
      rows={rows}
      query={q}
      backHref="/customers"
      restoreAction={restoreCustomerAction}
    />
  )
}
