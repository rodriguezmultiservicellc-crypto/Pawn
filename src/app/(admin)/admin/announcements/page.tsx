import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows } from '@/lib/reports/all-rows'
import { loadAllAnnouncements } from '@/lib/announcements/server'
import AnnouncementsAdminContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/announcements — messages from Sol Jewelry Suite to shops' staff (patches/0173). Superadmin only. */
export default async function AdminAnnouncementsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')

  const admin = createAdminClient()
  const [list, { data: shops }, reads] = await Promise.all([
    loadAllAnnouncements(),
    admin.from('tenants').select('id, name, dba').eq('is_active', true).order('name'),
    allRows<{ announcement_id: string }>('announcement_reads', (from, to) =>
      admin.from('announcement_reads').select('announcement_id').order('announcement_id').order('user_id').range(from, to),
    ),
  ])

  const readCounts: Record<string, number> = {}
  for (const r of reads) readCounts[r.announcement_id] = (readCounts[r.announcement_id] ?? 0) + 1

  return (
    <AnnouncementsAdminContent
      list={list}
      shops={(shops ?? []).map((s) => ({ id: s.id, name: s.dba?.trim() || s.name }))}
      readCounts={readCounts}
    />
  )
}
