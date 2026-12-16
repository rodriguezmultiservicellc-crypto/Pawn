import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { clientelingOn } from '@/lib/clienteling/server'
import { loadSavedHearts, loadWaitingWishes, type SavedHeart, type WaitingWish } from '@/lib/clienteling/website-wishes-server'
import WebsiteWishesContent from './content'

/**
 * /clienteling/website-wishes — hearts sent by the shop's website for a
 * shopper Sol could not place on ONE customer (patches/0277). The store's
 * Sales CRM switch AND 'clienteling.use'. Staff put each on a customer
 * (picked, or new) or dismiss it; one links by itself when a customer with
 * that email / phone is added later.
 */
export default async function WebsiteWishesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.use') || !(await clientelingOn(ctx.tenantId))) redirect('/dashboard')
  let rows: WaitingWish[] | null = null
  let total = 0
  try {
    const r = await loadWaitingWishes(ctx.tenantId)
    rows = r.rows
    total = r.total
  } catch (err) {
    console.error('[website-wishes] load', err instanceof Error ? err.message : err)
  }
  // Every heart that is on a customer's wish list stays listed here too (Eddy,
  // 2026-12-16: "it should stay in the CRM"). Its own failure is its own line.
  let saved: { rows: SavedHeart[]; total: number } | null = null
  try {
    saved = await loadSavedHearts(ctx.tenantId)
  } catch (err) {
    console.error('[website-wishes] saved', err instanceof Error ? err.message : err)
  }
  return <WebsiteWishesContent rows={rows} total={total} saved={saved} />
}
