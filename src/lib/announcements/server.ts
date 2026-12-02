import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { announcementState, matchesTenant, type Announcement } from './model'

/**
 * Announcement reads (patches/0173). The two tables have RLS on with NO
 * policy: the admin client, after the caller's own check (the admin layout
 * for the full list; the staff layout's getCtx + tenant membership for a
 * shop's list).
 */

const COLUMNS =
  'id, title, title_es, body, body_es, link_url, link_label, link_label_es, priority, target_type, target_module, target_tenant_ids, display_mode, is_active, starts_at, expires_at, created_at'

/** Every announcement, newest first (admin screen). */
export async function loadAllAnnouncements(): Promise<Announcement[]> {
  const { data } = await createAdminClient()
    .from('announcements')
    .select(COLUMNS)
    .order('created_at', { ascending: false })
    .limit(500)
  return (data ?? []) as Announcement[]
}

export type StaffAnnouncements = { list: Announcement[]; readIds: string[] }

/**
 * What a staff member sees in their shop right now: live, aimed at this
 * shop, newest first, plus which ones they marked read. The caller has
 * already confirmed the user is staff at `tenantId` (staff layout).
 */
export async function loadStaffAnnouncements(tenantId: string, userId: string): Promise<StaffAnnouncements> {
  const admin = createAdminClient()
  const [{ data: tenant }, { data: rows }, { data: reads }] = await Promise.all([
    admin.from('tenants').select('id, has_pawn, has_repair, has_retail, has_firearms').eq('id', tenantId).maybeSingle(),
    admin
      .from('announcements')
      .select(COLUMNS)
      .eq('is_active', true)
      .neq('display_mode', 'hidden')
      .order('created_at', { ascending: false })
      .limit(200),
    admin.from('announcement_reads').select('announcement_id').eq('user_id', userId),
  ])
  if (!tenant) return { list: [], readIds: [] }
  const now = new Date().toISOString()
  const list = ((rows ?? []) as Announcement[]).filter(
    (a) => announcementState(a, now) === 'live' && matchesTenant(a, tenant),
  )
  return { list, readIds: (reads ?? []).map((r) => r.announcement_id) }
}
