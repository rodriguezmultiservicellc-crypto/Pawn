/**
 * Cron — remove deleted customers' ID files once retention ends
 * (patches/0160, lib/compliance/file-purge*.ts).
 *
 * Only shops with settings.purge_deleted_customer_files ON; the rest are
 * left alone (Settings > Compliance shows them what would go). Daily.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only.
 */

import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { runFilePurge } from '@/lib/compliance/file-purge-server'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle(req: NextRequest) {
  const auth = req.headers.get('authorization')
  const expected = process.env.CRON_SECRET
  if (!auth || !expected || auth !== `Bearer ${expected}`) {
    return new NextResponse('unauthorized', { status: 401 })
  }

  const admin = createAdminClient()
  const { data: rows, error } = await admin
    .from('settings')
    .select('tenant_id, tenants!inner(is_active)')
    .eq('purge_deleted_customer_files', true)
    .eq('tenants.is_active', true)
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 })

  const summary: Array<{ tenant_id: string; customers: number; files: number; failed: number; error?: string }> = []
  for (const { tenant_id } of rows ?? []) {
    try {
      summary.push({ tenant_id, ...(await runFilePurge(tenant_id, null)) })
    } catch (err) {
      summary.push({ tenant_id, customers: 0, files: 0, failed: 0, error: err instanceof Error ? err.message : 'failed' })
    }
  }
  return NextResponse.json({ ok: true, tenants: summary })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('purge-customer-files', handle)
