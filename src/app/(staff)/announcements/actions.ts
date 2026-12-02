'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requireStaff } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadStaffAnnouncements } from '@/lib/announcements/server'

/**
 * A staff member marks an announcement read (patches/0173): the banner goes
 * away for them and the bell stops counting it. Only an announcement live
 * for their shop; the reads table has RLS on with no policy, so the admin
 * client writes THEIR OWN row after requireStaff().
 */
export async function markAnnouncementReadAction(id: string): Promise<{ ok: boolean }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId || !z.uuid().safeParse(id).success) return { ok: false }
  await requireStaff(ctx.tenantId)
  const { list } = await loadStaffAnnouncements(ctx.tenantId, ctx.userId)
  if (!list.some((a) => a.id === id)) return { ok: false }
  const { error } = await createAdminClient()
    .from('announcement_reads')
    .upsert({ announcement_id: id, user_id: ctx.userId }, { onConflict: 'announcement_id,user_id', ignoreDuplicates: true })
  if (error) return { ok: false }
  revalidatePath('/announcements')
  return { ok: true }
}
