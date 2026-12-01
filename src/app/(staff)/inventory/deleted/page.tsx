// Deleted stock (patches/0159) — owner / chain_admin / manager. Restore here.
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { canManageDeletes } from '@/lib/deletes/rules'
import { DeletedList, type DeletedRow } from '@/components/deletes/DeletedList'
import { restoreInventoryItemAction } from '../[id]/actions'
import { deleterNames } from '@/lib/deletes/deleter-names'

export default async function DeletedInventoryPage(props: {
  searchParams: Promise<{ q?: string }>
}) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!canManageDeletes(ctx.tenantRole)) redirect('/inventory')

  const q = ((await props.searchParams).q ?? '').trim()
  let query = ctx.supabase
    .from('inventory_items')
    .select('id, sku, description, list_price, deleted_at, deleted_by, deleted_reason')
    .eq('tenant_id', ctx.tenantId)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
    .limit(200)
  if (q) {
    const safe = q.replace(/[,()%]/g, ' ').trim()
    query = query.or(`sku.ilike.%${safe}%,description.ilike.%${safe}%`)
  }
  const { data } = await query
  const items = data ?? []
  const names = await deleterNames(createAdminClient(), items.map((i) => i.deleted_by))

  const rows: DeletedRow[] = items.map((i) => ({
    id: i.id,
    primary: i.sku,
    secondary: i.description,
    deletedAt: i.deleted_at as string,
    deletedBy: i.deleted_by ? (names.get(i.deleted_by) ?? null) : null,
    reason: i.deleted_reason,
  }))

  return (
    <DeletedList
      kind="item"
      rows={rows}
      query={q}
      backHref="/inventory"
      restoreAction={restoreInventoryItemAction}
    />
  )
}
