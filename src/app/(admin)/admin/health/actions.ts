'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { recordHealthRun } from '@/lib/health/checks-server'

/** "Run a checkup now" on Admin > System health (patches/0234). Superadmin only; never emails. */
export async function runCheckupNowAction(): Promise<{ critical: number; warning: number }> {
  await requireSuperAdmin()
  const result = await recordHealthRun('manual')
  revalidatePath('/admin/health')
  return result
}
