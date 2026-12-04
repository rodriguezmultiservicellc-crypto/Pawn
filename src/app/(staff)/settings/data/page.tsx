import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { listExports } from '@/lib/data-export/server'
import DataExportContent from './content'

/** The export is built after the request (after()) within this route's time. */
export const maxDuration = 300

/**
 * Settings → Data (patches/0201; Eddy, 2026-12-04: "the data belongs to the
 * agency"). The owner downloads everything of the store — a CSV per table
 * and every file — as one ZIP, any time. Owner / chain_admin only.
 */
export default async function DataSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') redirect('/settings')
  const jobs = await listExports(ctx.tenantId)
  return <DataExportContent jobs={jobs} />
}
