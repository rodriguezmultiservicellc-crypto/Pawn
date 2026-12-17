import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadPushedUpdates } from '@/lib/help/whats-new-server'
import AdminUpdatesContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/updates — what changed in the admin console and Sol's own rules. Superadmin only. */
export default async function AdminUpdatesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  // Which updates are also shown to stores. A failed read shows the list without the buttons' state.
  const pushed = await loadPushedUpdates().catch((e: unknown) => {
    console.error('[admin.updates] pushed read', e instanceof Error ? e.message : e)
    return null
  })
  return <AdminUpdatesContent pushed={pushed ? pushed.map((p) => ({ id: p.id, day: p.day })) : null} />
}
