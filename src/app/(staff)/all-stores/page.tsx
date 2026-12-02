import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadPortfolioScope, loadStoreSnapshot } from '@/lib/portfolio/server'
import { PORTFOLIO_MIN_STORES } from '@/lib/portfolio/scope'
import AllStoresContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /all-stores — the multi-store dashboard (Luna Azul's /portfolio for Sol
 * Pawn). For a person who runs 2+ stores: their own owner / manager
 * memberships, or chain_admin at an HQ. Stores come from the caller's own
 * memberships (loadPortfolioScope), never from the active-store cookie;
 * fewer than two → their dashboard. Each store's pawns and layaways stay
 * its own — this page only reads.
 */
export default async function AllStoresPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const stores = await loadPortfolioScope(ctx.userId)
  if (stores.length < PORTFOLIO_MIN_STORES) redirect('/dashboard')

  const snapshots = await Promise.all(stores.map((s) => loadStoreSnapshot(s)))
  return <AllStoresContent stores={snapshots} activeTenantId={ctx.tenantId} />
}
