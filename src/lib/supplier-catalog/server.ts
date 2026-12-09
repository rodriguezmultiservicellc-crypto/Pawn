import 'server-only'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Supplier catalog (patches/0217). The three tables have RLS on with NO
 * policy: everything is read / written with the service role AFTER
 * requirePermission('inventory.supplier_catalog') — guard first (rule 10).
 */
export async function supplierContext() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'inventory.supplier_catalog')
  return { ctx, tenantId: ctx.tenantId, userId, admin: createAdminClient() }
}

export const SUPPLIERS = ['quality_gold', 'other'] as const
export type Supplier = (typeof SUPPLIERS)[number]

export type SupplierImport = {
  id: string
  file_name: string
  kind: 'full' | 'update'
  status: 'running' | 'finished' | 'failed'
  rows_loaded: number
  inserted: number
  updated: number
  cost_changed: number
  discontinued: number
  rejected: number
  problems: Array<{ row: number; reason: string }>
  error: string | null
  started_at: string
  finished_at: string | null
}

export type SupplierConnectionView = {
  id: string
  supplier: Supplier
  vendorId: string
  vendorName: string
  accountNumber: string | null
  markupPct: number
  columnMap: Record<string, string>
  notes: string | null
  isActive: boolean
  lastImportAt: string | null
  counts: { total: number; in_stock: number; discontinued: number }
  imports: SupplierImport[]
}

/** The store's connections, each with its counts and last imports. */
export async function loadSupplierConnections(tenantId: string): Promise<SupplierConnectionView[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('supplier_connections')
    .select('id, supplier, vendor_id, account_number, markup_pct, column_map, notes, is_active, last_import_at, vendor:vendors(name)')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('created_at')
  if (error) throw new Error(error.message)
  const out: SupplierConnectionView[] = []
  for (const c of data ?? []) {
    const [{ data: counts }, { data: imports }] = await Promise.all([
      admin.rpc('supplier_catalog_counts', { p_tenant_id: tenantId, p_connection_id: c.id }),
      admin
        .from('supplier_catalog_imports')
        .select('id, file_name, kind, status, rows_loaded, inserted, updated, cost_changed, discontinued, rejected, problems, error, started_at, finished_at')
        .eq('tenant_id', tenantId)
        .eq('connection_id', c.id)
        .order('started_at', { ascending: false })
        .limit(5),
    ])
    const vendor = c.vendor as { name: string } | null
    out.push({
      id: c.id,
      supplier: c.supplier as Supplier,
      vendorId: c.vendor_id,
      vendorName: vendor?.name ?? '',
      accountNumber: c.account_number,
      markupPct: Number(c.markup_pct),
      columnMap: (c.column_map ?? {}) as Record<string, string>,
      notes: c.notes,
      isActive: c.is_active,
      lastImportAt: c.last_import_at,
      counts: (counts as SupplierConnectionView['counts'] | null) ?? { total: 0, in_stock: 0, discontinued: 0 },
      imports: (imports ?? []) as unknown as SupplierImport[],
    })
  }
  return out
}
