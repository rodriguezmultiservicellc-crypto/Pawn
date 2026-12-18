import { reportToday } from '@/lib/reports/range'
import { pdfResponse } from '@/lib/reports/http'
import { renderReportPdf } from '@/lib/pdf/reports/render-report'
import type { ReportPdfColumn } from '@/lib/pdf/reports/ReportPDF'
import { logAudit } from '@/lib/audit'
import type { CommissionLine } from '@/lib/team/commissions-server'
import { commissionExport } from '@/lib/team/commissions-export-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const money = (n: number): string => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

const COLUMNS: ReadonlyArray<ReportPdfColumn<CommissionLine>> = [
  { header: 'DATE', width: '11%', mono: true, cell: (r) => r.created_at.slice(0, 10) },
  { header: 'PERSON', width: '16%', cell: (r) => r.user_name },
  { header: 'WHAT', width: '11%', cell: (r) => r.reason },
  { header: 'SALE / TICKET', width: '12%', mono: true, cell: (r) => r.sale_number ?? r.ticket_number ?? '' },
  { header: 'ITEM', width: '22%', cell: (r) => r.description ?? (r.source === 'repair' ? 'Repair' : '') },
  { header: 'ON', width: '10%', align: 'right', mono: true, cell: (r) => money(r.basis) },
  { header: 'RATE', width: '7%', align: 'right', mono: true, cell: (r) => `${Math.round(r.rate * 10000) / 100}%` },
  { header: 'COMMISSION', width: '11%', align: 'right', mono: true, cell: (r) => money(r.amount) },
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
    changes: { report: 'commissions', format: 'pdf', who: x.who, from: x.guarded.range.from, to: x.guarded.range.to, row_count: x.report.lines.length },
  })
  const buffer = await renderReportPdf({
    title: 'Commissions',
    tenantLabel: x.guarded.scope.tenantName,
    range: x.guarded.range,
    printedOn: reportToday(x.guarded.range),
    totals: [
      { label: 'NET COMMISSION', value: money(x.report.net) },
      { label: 'PEOPLE', value: String(x.report.totals.length) },
    ],
    columns: COLUMNS,
    rows: x.report.lines,
    emptyMessage: 'No commission in range.',
    sections: [
      {
        heading: 'By person',
        lines: x.report.totals.map((p) => ({
          label: p.name,
          value: `earned ${money(p.earned)} · taken back ${money(p.takenBack)} · net ${money(p.net)}`,
        })),
      },
    ],
  })
  return pdfResponse(`commissions-${x.guarded.range.from}_to_${x.guarded.range.to}.pdf`, buffer)
}
