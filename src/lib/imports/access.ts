import 'server-only'
import type { getCtx } from '@/lib/supabase/ctx'

type Ctx = NonNullable<Awaited<ReturnType<typeof getCtx>>>

/**
 * May the caller bulk-import into the active shop (customers, inventory,
 * sales, xPawn tickets)? The 'inventory.import' permission (patches/0191).
 * A chain_admin at the parent HQ counts for a child shop: getCtx resolves
 * the role through resolveTenantRole (rule 51), and chain_admin has every
 * permission.
 */
export function canImport(ctx: Ctx): boolean {
  return !!ctx.tenantId && ctx.can('inventory.import')
}
