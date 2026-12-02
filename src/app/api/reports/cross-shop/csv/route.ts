import { getCtx } from '@/lib/supabase/ctx'
import { csvResponse, rowsToCsv, type CsvColumn } from '@/lib/reports/http'
import { loadPortfolioScope } from '@/lib/portfolio/server'
import { PORTFOLIO_MIN_STORES } from '@/lib/portfolio/scope'
import { loadStoreRollup, rollupRange, type StoreRollupRow } from '@/lib/portfolio/rollup'
import { change, PERIOD_METRICS } from '@/lib/portfolio/compare'
import { logAudit } from '@/lib/audit'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Stores side by side — CSV (rule 51). Per metric: the period, the period
 * before, and the change (fraction). The person's own stores only
 * (loadPortfolioScope).
 */
type Row = Pick<StoreRollupRow, 'name' | 'current' | 'prior' | 'openLoans' | 'principalOut'> & { id: string }

const round4 = (v: number) => Math.round(v * 10000) / 10000

const COLUMNS: ReadonlyArray<CsvColumn<Row>> = [
  { header: 'store_id', value: 'id' },
  { header: 'store', value: 'name' },
  ...PERIOD_METRICS.flatMap((m): CsvColumn<Row>[] => [
    { header: m, value: (r) => round4(r.current[m]) },
    { header: `${m}_prior`, value: (r) => round4(r.prior[m]) },
    {
      header: `${m}_change`,
      value: (r) => {
        const c = change(r.current[m], r.prior[m])
        return c === null ? '' : round4(c)
      },
    },
  ]),
  { header: 'open_pawns_now', value: 'openLoans' },
  { header: 'principal_out_now', value: (r) => round4(r.principalOut) },
]

export async function GET(req: Request) {
  const ctx = await getCtx()
  if (!ctx) return new Response('unauthorized', { status: 401 })
  const stores = await loadPortfolioScope(ctx.userId)
  if (stores.length < PORTFOLIO_MIN_STORES) return new Response('forbidden', { status: 403 })

  const url = new URL(req.url)
  const range = rollupRange(stores, url.searchParams.get('from'), url.searchParams.get('to'))
  const result = await loadStoreRollup(stores, range.from, range.to)
  const rows: Row[] = [...result.rows, { id: 'all', name: 'All stores', ...result.total }]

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
      changes: { report: 'cross-shop', format: 'csv', from: range.from, to: range.to, stores: stores.map((s) => s.id) },
    })
  }

  return csvResponse(`stores-side-by-side-${range.from}_to_${range.to}.csv`, rowsToCsv(rows, COLUMNS))
}
