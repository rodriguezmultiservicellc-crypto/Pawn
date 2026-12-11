import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { listAllTutorials } from '@/lib/help/tutorials-server'
import TutorialsAdminContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/tutorials — the how-to videos staff watch on /help/videos (patches/0233). Superadmin only. */
export default async function AdminTutorialsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  return <TutorialsAdminContent videos={await listAllTutorials()} />
}
