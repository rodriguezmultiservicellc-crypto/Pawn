import { guardReportRequest } from '@/lib/reports/api-guard'
import { reportToday } from '@/lib/reports/range'
import { getMemoReport, type MemoActivityKind, type MemoActivityRow } from '@/lib/reports/memo'
import { pdfResponse } from '@/lib/reports/http'
import { renderReportPdf } from '@/lib/pdf/reports/render-report'
import type { ReportPdfColumn } from '@/lib/pdf/reports/ReportPDF'
import { hasPermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const money = (n: number): string => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

const KIND: Record<MemoActivityKind, string> = {
  marked: 'On memo',
  back_on_memo: 'Back on memo',
  sold: 'Sold',
  bought: 'Bought',
  returned: 'Returned',
  cancelled: 'Not memo',
}

const COLUMNS: ReadonlyArray<ReportPdfColumn<MemoActivityRow>> = [
  { header: 'DAY', width: '9%', mono: true, cell: (r) => r.day },
  { header: 'WHAT', width: '10%', cell: (r) => KIND[r.kind] + (r.undone ? ' (undone)' : '') },
  { header: 'SKU', width: '9%', mono: true, cell: (r) => r.sku ?? '—' },
  { header: 'DESCRIPTION', width: '15%', cell: (r) => r.description ?? '' },
  { header: 'VENDOR', width: '10%', cell: (r) => r.vendor },
  { header: 'WT / KT', width: '8%', mono: true, cell: (r) => (r.weight_grams == null ? '—' : `${r.weight_grams}g ${r.purity ?? ''}`) },
  { header: '24K/OZ', width: '8%', align: 'right', mono: true, cell: (r) => (r.gold_oz == null ? '—' : money(r.gold_oz)) },
  { header: 'GOLD VAL', width: '8%', align: 'right', mono: true, cell: (r) => (r.gold_value == null ? '—' : money(r.gold_value)) },
  { header: 'COST', width: '7%', align: 'right', mono: true, cell: (r) => money(r.cost) },
  { header: 'SOLD FOR', width: '7%', align: 'right', mono: true, cell: (r) => (r.sale_price == null ? '—' : money(r.sale_price)) },
  { header: 'MARGIN', width: '5%', align: 'right', mono: true, cell: (r) => (r.margin == null ? '—' : money(r.margin)) },
  { header: 'BILL', width: '4%', mono: true, cell: (r) => r.bill_number ?? '' },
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
    changes: { report: 'memo', format: 'pdf', from: guarded.range.from, to: guarded.range.to, row_count: report.activity.length },
  })
  const tt = report.totals
  const buffer = await renderReportPdf({
    title: 'Memo Stock',
    subtitle: 'On memo now and owed are as of the printed date; activity is for the dates shown.',
    tenantLabel: guarded.scope.tenantName,
    range: guarded.range,
    printedOn: reportToday(guarded.range),
    totals: [
      { label: 'ON MEMO', value: `${tt.now_pieces} · ${money(tt.now_cost)}` },
      { label: 'SOLD', value: `${tt.sold} · ${money(tt.sales)}` },
      { label: 'MARGIN', value: money(tt.margin) },
      { label: 'OWED', value: `${money(tt.owed)} (${money(tt.overdue)} overdue)` },
    ],
    columns: COLUMNS,
    rows: report.activity,
    emptyMessage: 'No memo activity in range.',
    sections: [
      {
        heading: 'On memo now, by vendor',
        lines: report.now.map((v) => ({
          label: v.vendor,
          value: `${v.pieces} pieces · ${money(v.cost)} · ${v.past_due} past return-by · ${v.due_soon} due in 7 days`,
        })),
      },
      {
        heading: 'By vendor, dates shown',
        lines: report.byVendor.map((v) => ({
          label: v.vendor,
          value: `${v.sold} sold · ${v.bought} bought · ${v.returned} returned · owed ${money(v.owed_cost)} · gold value that day ${money(v.gold_value)} · sales ${money(v.sales)} · margin ${money(v.margin)}`,
        })),
      },
      {
        heading: 'Owed on memo bills',
        lines: report.owed.map((b) => ({
          label: `${b.bill_number} · ${b.vendor}`,
          value: `due ${b.due_on}${b.overdue ? ' (overdue)' : ''} · balance ${money(b.balance)}`,
        })),
      },
    ],
  })
  return pdfResponse(`memo-${guarded.range.from}_to_${guarded.range.to}.pdf`, buffer)
}
