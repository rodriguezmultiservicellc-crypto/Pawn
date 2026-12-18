import { csvResponse, csvSafeText, rowsToCsv, type CsvColumn } from '@/lib/reports/http'
import { logAudit } from '@/lib/audit'
import type { CommissionLine } from '@/lib/team/commissions-server'
import { commissionExport } from '@/lib/team/commissions-export-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const COLUMNS: ReadonlyArray<CsvColumn<CommissionLine>> = [
  { header: 'when', value: 'created_at' },
  { header: 'person', value: (r) => csvSafeText(r.user_name) },
  { header: 'reason', value: 'reason' },
  { header: 'source', value: 'source' },
  { header: 'sale_or_ticket', value: (r) => r.sale_number ?? r.ticket_number ?? '' },
  { header: 'item', value: (r) => csvSafeText(r.description ?? '') },
  { header: 'category', value: (r) => r.category ?? '' },
  { header: 'basis', value: 'basis' },
  { header: 'rate', value: 'rate' },
  { header: 'commission', value: 'amount' },
]

export async function GET(req: Request) {
  const x = await commissionExport(req)
  if (x instanceof Response) return x
  await logAudit({
    tenantId: x.guarded.tenantId,
    userId: x.guarded.userId,
    action: 'export',
    tableName: 'commission_entries',
    recordId: x.guarded.tenantId,
    changes: { report: 'commissions', format: 'csv', who: x.who, from: x.guarded.range.from, to: x.guarded.range.to, row_count: x.report.lines.length },
  })
  return csvResponse(`commissions-${x.guarded.range.from}_to_${x.guarded.range.to}.csv`, rowsToCsv(x.report.lines, COLUMNS))
}
