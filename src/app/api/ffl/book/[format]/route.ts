/**
 * GET /api/ffl/book/{csv|pdf}?view=open|all&q= — the gun log for an ATF
 * inspection (patches/0153). Same roles and switch as the page (fflContext).
 * The book's own words stay English, like the ticket (rule 6 exception).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { fflContext, loadBook, type BookLine } from '@/lib/ffl/server'
import { csvResponse, pdfResponse, rowsToCsv, type CsvColumn } from '@/lib/reports/http'
import { renderReportPdf } from '@/lib/pdf/reports/render-report'
import type { ReportPdfColumn } from '@/lib/pdf/reports/ReportPDF'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const firearm = (l: BookLine) =>
  [l.manufacturer, l.importer ? `(imp. ${l.importer})` : null, l.model, l.type, l.caliber].filter(Boolean).join(' ')
const acqFrom = (l: BookLine) => [l.acqName, l.acqFfl ? `FFL ${l.acqFfl}` : l.acqAddress].filter(Boolean).join(', ')
const dispTo = (l: BookLine) =>
  l.voidedAt
    ? `VOID: ${l.voidReason ?? ''}`
    : [l.dispName, l.dispFfl ? `FFL ${l.dispFfl}` : l.dispAddress, l.form4473 ? `4473 ${l.form4473}` : null]
        .filter(Boolean)
        .join(', ')

const CSV: ReadonlyArray<CsvColumn<BookLine>> = [
  { header: 'Line', value: 'line' },
  { header: 'Manufacturer', value: 'manufacturer' },
  { header: 'Importer', value: 'importer' },
  { header: 'Model', value: 'model' },
  { header: 'Serial', value: 'serial' },
  { header: 'Type', value: 'type' },
  { header: 'Caliber/Gauge', value: 'caliber' },
  { header: 'Date acquired', value: 'acquiredOn' },
  { header: 'Acquired how', value: 'acqKind' },
  { header: 'Acquired from', value: 'acqName' },
  { header: 'Address', value: 'acqAddress' },
  { header: 'FFL', value: 'acqFfl' },
  { header: 'Date disposed', value: 'disposedOn' },
  { header: 'Disposed how', value: 'dispKind' },
  { header: 'Disposed to', value: 'dispName' },
  { header: 'Address', value: 'dispAddress' },
  { header: 'FFL', value: 'dispFfl' },
  { header: '4473', value: 'form4473' },
  { header: 'NICS', value: 'nics' },
  { header: 'Void', value: (l) => (l.voidedAt ? l.voidReason : '') },
  { header: 'Corrections', value: 'corrections' },
]

const PDF: ReadonlyArray<ReportPdfColumn<BookLine>> = [
  { header: '#', width: '5%', mono: true, cell: (l) => String(l.line) },
  { header: 'FIREARM', width: '22%', cell: firearm },
  { header: 'SERIAL', width: '11%', mono: true, cell: (l) => l.serial ?? 'NONE' },
  { header: 'ACQUIRED', width: '9%', mono: true, cell: (l) => l.acquiredOn },
  { header: 'FROM', width: '20%', cell: acqFrom },
  { header: 'DISPOSED', width: '9%', mono: true, cell: (l) => l.disposedOn ?? '' },
  { header: 'TO', width: '24%', cell: dispTo },
]

export async function GET(req: Request, props: { params: Promise<{ format: string }> }) {
  const { format } = await props.params
  if (format !== 'csv' && format !== 'pdf') return new Response('Not found', { status: 404 })
  const ctx = await fflContext()
  const url = new URL(req.url)
  const open = url.searchParams.get('view') !== 'all'
  const q = (url.searchParams.get('q') ?? '').slice(0, 80)
  const lines = (await loadBook(ctx.tenantId, { open, q })).sort((a, b) => a.line - b.line)
  const { data: t } = await createAdminClient().from('tenants').select('name, timezone').eq('id', ctx.tenantId).maybeSingle()
  const today = new Date().toLocaleDateString('en-CA', { timeZone: t?.timezone ?? 'America/New_York' })

  await logAudit({
    tenantId: ctx.tenantId, userId: ctx.userId, action: 'export', tableName: 'ffl_book', recordId: ctx.tenantId,
    changes: { report: 'ffl-book', format, view: open ? 'open' : 'all', q: q || null, row_count: lines.length },
  })

  const name = `gun-log-${open ? 'open' : 'all'}-${today}`
  if (format === 'csv') return csvResponse(`${name}.csv`, rowsToCsv(lines, CSV))
  const buffer = await renderReportPdf({
    title: 'Firearms Acquisition & Disposition Record',
    subtitle: [ctx.license.number ? `FFL ${ctx.license.number}` : null, open ? 'Firearms on hand' : 'All lines'].filter(Boolean).join(' · '),
    tenantLabel: t?.name ?? '',
    range: { from: lines[0]?.acquiredOn ?? today, to: today },
    printedOn: today,
    columns: PDF,
    rows: lines,
    emptyMessage: 'No lines.',
  })
  return pdfResponse(`${name}.pdf`, buffer)
}
