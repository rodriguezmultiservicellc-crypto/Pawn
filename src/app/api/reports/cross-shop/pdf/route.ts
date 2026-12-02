import { getCtx } from '@/lib/supabase/ctx'
import { reportToday } from '@/lib/reports/range'
import { pdfResponse } from '@/lib/reports/http'
import { renderReportPdf } from '@/lib/pdf/reports/render-report'
import type { ReportPdfColumn } from '@/lib/pdf/reports/ReportPDF'
import { loadPortfolioScope } from '@/lib/portfolio/server'
import { PORTFOLIO_MIN_STORES } from '@/lib/portfolio/scope'
import { loadStoreRollup, rollupRange, type StoreRollupRow } from '@/lib/portfolio/rollup'
import { change, type PeriodMetric } from '@/lib/portfolio/compare'
import { logAudit } from '@/lib/audit'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Stores side by side — PDF (rule 51). The person's own stores only (loadPortfolioScope). */
type Row = Pick<StoreRollupRow, 'name' | 'current' | 'prior' | 'openLoans' | 'principalOut'>

const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const withChange = (r: Row, m: PeriodMetric, fmt: (n: number) => string) => {
  const c = change(r.current[m], r.prior[m])
  return c === null ? fmt(r.current[m]) : `${fmt(r.current[m])} (${c >= 0 ? '+' : ''}${Math.round(c * 100)}%)`
}
const count = (n: number) => String(n)

const COLUMNS: ReadonlyArray<ReportPdfColumn<Row>> = [
  { header: 'STORE', width: '16%', cell: (r) => r.name },
  { header: 'NET SALES', width: '13%', align: 'right', mono: true, cell: (r) => withChange(r, 'salesNet', money) },
  { header: 'INTEREST', width: '12%', align: 'right', mono: true, cell: (r) => withChange(r, 'interest', money) },
  { header: 'PAWNS', width: '8%', align: 'right', mono: true, cell: (r) => withChange(r, 'pawnsCount', count) },
  { header: 'LENT', width: '12%', align: 'right', mono: true, cell: (r) => withChange(r, 'pawnsPrincipal', money) },
  { header: 'RED / FORF', width: '8%', align: 'right', mono: true, cell: (r) => `${r.current.redemptions} / ${r.current.forfeitures}` },
  { header: 'BUYS PAID', width: '11%', align: 'right', mono: true, cell: (r) => withChange(r, 'buysPaid', money) },
  { header: 'OPEN PAWNS', width: '8%', align: 'right', mono: true, cell: (r) => count(r.openLoans) },
  { header: 'PRINCIPAL OUT', width: '12%', align: 'right', mono: true, cell: (r) => money(r.principalOut) },
]

export async function GET(req: Request) {
  const ctx = await getCtx()
  if (!ctx) return new Response('unauthorized', { status: 401 })
  const stores = await loadPortfolioScope(ctx.userId)
  if (stores.length < PORTFOLIO_MIN_STORES) return new Response('forbidden', { status: 403 })

  const url = new URL(req.url)
  const range = rollupRange(stores, url.searchParams.get('from'), url.searchParams.get('to'))
  const result = await loadStoreRollup(stores, range.from, range.to)

  // Logged on one of the person's OWN stores (the checked list above) — never
  // on the active-store cookie, which nothing here has checked.
  const auditStore = stores[0]
  if (auditStore) {
    await logAudit({
      tenantId: auditStore.id,
      userId: ctx.userId,
      action: 'export',
      tableName: 'tenants',
      recordId: auditStore.id,
      changes: { report: 'cross-shop', format: 'pdf', from: range.from, to: range.to, stores: stores.map((s) => s.id) },
    })
  }

  const buffer = await renderReportPdf({
    title: 'Stores side by side',
    tenantLabel: `${stores.length} stores · compared with ${result.prior.from} to ${result.prior.to}`,
    range,
    printedOn: reportToday(range),
    totals: [
      { label: 'NET SALES', value: money(result.total.current.salesNet) },
      { label: 'INTEREST', value: money(result.total.current.interest) },
      { label: 'AMOUNT LENT', value: money(result.total.current.pawnsPrincipal) },
      { label: 'PRINCIPAL OUT', value: money(result.total.principalOut) },
    ],
    columns: COLUMNS,
    rows: [...result.rows, { name: 'ALL STORES', ...result.total }],
    emptyMessage: 'No stores.',
  })

  return pdfResponse(`stores-side-by-side-${range.from}_to_${range.to}.pdf`, buffer)
}
