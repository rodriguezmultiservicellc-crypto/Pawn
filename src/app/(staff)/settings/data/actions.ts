'use server'

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { exportDownloadUrl, queueExport, runExport } from '@/lib/data-export/server'

/**
 * Settings → Data (patches/0201): the owner takes ALL the store's data.
 * Owner / chain_admin only — like the other whole-store powers (general
 * settings, team, billing), it is not a permission key (rule 56).
 */
async function ownerCtx() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireRoleInTenant(ctx.tenantId, ['owner', 'chain_admin'])
  return { tenantId: ctx.tenantId, userId }
}

export async function requestExportAction(): Promise<{ ok: true; existing: boolean } | { ok: false }> {
  const { tenantId, userId } = await ownerCtx()
  let job: { jobId: string; existing: boolean }
  try {
    job = await queueExport(tenantId, 'owner_request', userId)
  } catch (e) {
    console.error('[data-export] queue', e instanceof Error ? e.message : e)
    return { ok: false }
  }
  if (!job.existing) {
    await logAudit({ tenantId, userId, action: 'data_export_requested', tableName: 'data_export_jobs', recordId: job.jobId, changes: { reason: 'owner_request' } })
    // Built after the answer is sent; the cron picks it up if this run dies.
    after(() => runExport(job.jobId))
  }
  revalidatePath('/settings/data')
  return { ok: true, existing: job.existing }
}

export async function exportDownloadAction(jobId: string): Promise<{ ok: true; url: string } | { ok: false }> {
  const { tenantId, userId } = await ownerCtx()
  const url = await exportDownloadUrl(tenantId, String(jobId ?? ''))
  if (!url) return { ok: false }
  await logAudit({ tenantId, userId, action: 'data_export_downloaded', tableName: 'data_export_jobs', recordId: jobId, changes: {} })
  return { ok: true, url }
}
