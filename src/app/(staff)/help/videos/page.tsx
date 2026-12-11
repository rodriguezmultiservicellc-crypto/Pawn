import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireStaff } from '@/lib/supabase/guards'
import { listPublishedTutorials } from '@/lib/help/tutorials-server'
import VideosContent from './content'

/** /help/videos — the published how-to videos (patches/0233). Every staff member. */
export default async function HowToVideosPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requireStaff(ctx.tenantId)
  return <VideosContent videos={await listPublishedTutorials()} />
}
