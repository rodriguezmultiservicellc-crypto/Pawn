'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { saveVoiceProfile, type SaveVoiceProfileResult } from '@/lib/voice/profile-server'

/** Settings → Phone agent: save the store's answers (owner / chain_admin, patches/0323). */
export async function saveVoiceProfileAction(input: unknown): Promise<SaveVoiceProfileResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireOwner(ctx.tenantId)
  const r = await saveVoiceProfile(ctx.tenantId, userId, input)
  if (r.ok) {
    revalidatePath('/settings/phone-agent')
    revalidatePath(`/admin/tenants/${ctx.tenantId}`)
  }
  return r
}
