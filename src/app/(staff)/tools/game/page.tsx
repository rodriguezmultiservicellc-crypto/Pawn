import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import GemChase from './content'

/**
 * Gem Chase (Eddy, 2026-11-28) — a maze-chase game under System tools.
 * Permission 'tools.game' (every staff role by default). Nothing is saved to the database; the best score lives
 * in this browser only.
 */
export default async function GamePage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'tools.game')
  return <GemChase />
}
