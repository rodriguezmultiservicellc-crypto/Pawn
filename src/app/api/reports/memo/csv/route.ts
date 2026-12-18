import { guardReportRequest } from '@/lib/reports/api-guard'
import { getMemoReport, type MemoActivityRow } from '@/lib/reports/memo'
import { csvResponse, csvSafeText, rowsToCsv, type CsvColumn } from '@/lib/reports/http'
import { hasPermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** The memo report's activity, one row per event (patches/0325). Typed text is made safe (rule 53). */
const COLUMNS: ReadonlyArray<CsvColumn<MemoActivityRow>> = [
  { header: 'when', value: 'at' },
  { header: 'what', value: 'kind' },
  { header: 'sale_undone', value: (r) => (r.undone ? 'yes' : '') },
  { header: 'sku', value: (r) => csvSafeText(r.sku ?? '') },
  { header: 'description', value: (r) => csvSafeText(r.description ?? '') },
  { header: 'vendor', value: (r) => csvSafeText(r.vendor) },
  { header: 'sale_day', value: (r) => (r.kind === 'sold' || r.kind === 'bought' ? r.day : '') },
  { header: 'weight_grams', value: 'weight_grams' },
  { header: 'purity', value: (r) => csvSafeText(r.purity ?? '') },
  { header: 'gold_24k_per_oz_that_day', value: 'gold_oz' },
  { header: 'gold_value_that_day', value: 'gold_value' },
  { header: 'memo_cost', value: 'cost' },
  { header: 'sold_for', value: 'sale_price' },
  { header: 'margin', value: 'margin' },
  { header: 'bill', value: (r) => r.bill_number ?? '' },
  { header: 'item_id', value: 'item_id' },
  { header: 'sale_id', value: 'sale_id' },
]

export async function GET(req: Request) {
  const guarded = await guardReportRequest(req)
  if (guarded instanceof Response) return guarded
  if (!(await hasPermission(guarded.tenantId, 'inventory.memo'))) return new Response('forbidden', { status: 403 })
  const report = await getMemoReport({ admin: createAdminClient(), tenantIds: guarded.scope.tenantIds, range: guarded.range })
  await logAudit({
    tenantId: guarded.tenantId,
    userId: guarded.userId,
    action: 'export',
    tableName: 'inventory_memos',
    recordId: guarded.tenantId,
    changes: { report: 'memo', format: 'csv', from: guarded.range.from, to: guarded.range.to, row_count: report.activity.length },
  })
  return csvResponse(`memo-${guarded.range.from}_to_${guarded.range.to}.csv`, rowsToCsv(report.activity, COLUMNS))
}
