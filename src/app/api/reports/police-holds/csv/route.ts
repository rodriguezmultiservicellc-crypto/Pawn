/**
 * GET /api/reports/police-holds/csv?from=&to= — police holds on pawn tickets
 * (patches/0157) for the Police report: placed in the range, plus every hold
 * still active. A list for the shop and the agencies — the LeadsOnline file
 * has no field for a hold, so it is not in that file.
 */

import { guardReportRequest } from '@/lib/reports/api-guard'
import { reportBounds } from '@/lib/reports/range'
import { csvResponse, rowsToCsv, type CsvColumn } from '@/lib/reports/http'
import { loadPoliceHoldsReport, type PoliceHoldReportRow } from '@/lib/pawn/police-hold'
import { logAudit } from '@/lib/audit'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const POLICE_REPORT_ROLES = new Set<string>(['owner', 'chain_admin', 'manager'])

export async function GET(req: Request) {
  const guarded = await guardReportRequest(req)
  if (guarded instanceof Response) return guarded
  // Customer names beside police cases: the same people who may see and send
  // the Police report (sendToLeadsOnlineAction), not every staff role.
  if (!POLICE_REPORT_ROLES.has(guarded.tenantRole)) {
    return new Response('forbidden', { status: 403 })
  }
  const tz = guarded.range.timezone
  const at = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString('en-US', { timeZone: tz, hour12: false }) : ''
  const rows = await loadPoliceHoldsReport(guarded.tenantId, reportBounds(guarded.range))

  const COLUMNS: ReadonlyArray<CsvColumn<PoliceHoldReportRow>> = [
    { header: 'Ticket', value: 'ticketNumber' },
    { header: 'Customer', value: 'customer' },
    { header: 'Item', value: (r) => r.item ?? 'Whole ticket' },
    { header: 'Agency / jurisdiction', value: 'agency' },
    { header: 'Badge', value: 'badge' },
    { header: 'Officer', value: 'officer' },
    { header: 'Case', value: 'caseNumber' },
    { header: 'Placed', value: (r) => at(r.placedAt) },
    { header: 'Status', value: (r) => (r.releasedAt ? 'Released' : 'Active') },
    { header: 'Released', value: (r) => at(r.releasedAt) },
    { header: 'Release reason', value: 'releaseReason' },
    { header: 'Notes', value: 'notes' },
  ]

  await logAudit({
    tenantId: guarded.tenantId,
    userId: guarded.userId,
    action: 'export',
    tableName: 'loan_police_holds',
    recordId: guarded.tenantId,
    changes: { report: 'police-holds', format: 'csv', from: guarded.range.from, to: guarded.range.to, row_count: rows.length },
  })
  return csvResponse(`police-holds-${guarded.range.from}_to_${guarded.range.to}.csv`, rowsToCsv(rows, COLUMNS))
}
