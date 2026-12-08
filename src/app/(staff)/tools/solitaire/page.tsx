import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import GemSolitaire from './content'

/**
 * Gem Solitaire (Eddy, 2026-12-08) — a seven-column patience card game under
 * System tools, next to Gem Chase. Permission 'tools.solitaire' (every staff
 * role by default). Nothing is saved to the database; wins and the best time
 * live in this browser only.
 */
export default async function SolitairePage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'tools.solitaire')
  return <GemSolitaire />
}
