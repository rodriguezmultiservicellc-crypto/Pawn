import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadPortfolioScope } from '@/lib/portfolio/server'
import { PORTFOLIO_MIN_STORES } from '@/lib/portfolio/scope'
import { loadStoreRollup, rollupRange } from '@/lib/portfolio/rollup'
import CrossShopContent from './content'

export const dynamic = 'force-dynamic'

type SearchParams = Promise<{ from?: string; to?: string }>

/**
 * Stores side by side (rule 51): every store the person runs, for the
 * chosen dates, with the same-length period before. Stores come from the
 * person's OWN memberships (loadPortfolioScope) — owner / manager at 2+
 * stores, or chain_admin at an HQ — not from the active store.
 */
export default async function CrossShopPage(props: { searchParams: SearchParams }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const stores = await loadPortfolioScope(ctx.userId)
  if (stores.length < PORTFOLIO_MIN_STORES) redirect('/reports')

  const params = await props.searchParams
  // Calendar days; each store reads them in its own timezone.
  const range = rollupRange(stores, params.from, params.to)
  const result = await loadStoreRollup(stores, range.from, range.to)

  return (
    <CrossShopContent
      from={range.from}
      to={range.to}
      priorFrom={result.prior.from}
      priorTo={result.prior.to}
      rows={result.rows}
      total={result.total}
    />
  )
}
