// src/lib/compliance/file-purge-server.ts
//
// The purge of deleted customers' ID files (patches/0160). `planFilePurge`
// reads; `runFilePurge` removes what is due — every object under
// customer-documents/<tenant>/<customer>/ (ID scans, signatures, every photo
// ever taken) — then stamps the rows. Service role; the cron and the
// Settings > Compliance card are the only callers.
import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { CUSTOMER_DOCUMENTS_BUCKET } from '@/lib/supabase/storage'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { logAudit } from '@/lib/audit'
import { filePurgeVerdict } from './file-purge'

type Admin = ReturnType<typeof createAdminClient>

export type PurgePlanRow = {
  customerId: string
  name: string
  deletedAt: string
  on: string
  due: boolean
}

const OPEN_LOAN = ['active', 'extended', 'partial_paid']

/** Deleted, not merged, not yet purged customers of a shop, with their date. */
export async function planFilePurge(tenantId: string): Promise<{ today: string; rows: PurgePlanRow[] }> {
  const admin = createAdminClient()
  const rules = await loadTenantRules(admin, tenantId)
  const today = todayInTimezone(rules.timezone)

  const { data: customers } = await admin
    .from('customers')
    .select('id, first_name, last_name, deleted_at, merged_into_id, files_purged_at')
    .eq('tenant_id', tenantId)
    .not('deleted_at', 'is', null)
    .is('merged_into_id', null)
    .is('files_purged_at', null)
    .order('deleted_at', { ascending: true })
    .limit(500)

  const rows: PurgePlanRow[] = []
  for (const c of customers ?? []) {
    const [{ data: loans }, { data: lastBuy }] = await Promise.all([
      admin
        .from('loans')
        .select('status, updated_at')
        .eq('tenant_id', tenantId)
        .eq('customer_id', c.id)
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(50),
      admin
        .from('compliance_log')
        .select('occurred_at')
        .eq('tenant_id', tenantId)
        .eq('customer_snapshot->>id', c.id)
        .order('occurred_at', { ascending: false })
        .limit(1),
    ])
    const lastLoan = loans?.[0]?.updated_at ?? null
    const lastTx = [lastLoan, lastBuy?.[0]?.occurred_at ?? null]
      .filter((x): x is string => !!x)
      .sort()
      .at(-1) ?? null
    const v = filePurgeVerdict(
      {
        deletedAt: c.deleted_at as string,
        mergedIntoId: c.merged_into_id,
        filesPurgedAt: c.files_purged_at,
        hasOpenLoan: (loans ?? []).some((l) => OPEN_LOAN.includes(l.status)),
        lastTransactionAt: lastTx,
      },
      rules.retentionYears,
      today,
    )
    if (!('on' in v)) continue
    rows.push({
      customerId: c.id,
      name: `${c.first_name} ${c.last_name}`.trim(),
      deletedAt: c.deleted_at as string,
      on: v.on,
      due: v.purge,
    })
  }
  return { today, rows }
}

async function listFolder(admin: Admin, prefix: string): Promise<string[]> {
  const out: string[] = []
  const { data } = await admin.storage.from(CUSTOMER_DOCUMENTS_BUCKET).list(prefix, { limit: 1000 })
  for (const entry of data ?? []) {
    const path = `${prefix}/${entry.name}`
    // A folder has no id; files do.
    if (entry.id) out.push(path)
    else out.push(...(await listFolder(admin, path)))
  }
  return out
}

/** Remove the files of every DUE customer. Returns how many customers / files. */
export async function runFilePurge(
  tenantId: string,
  userId: string | null,
): Promise<{ customers: number; files: number; failed: number }> {
  const admin = createAdminClient()
  const { rows } = await planFilePurge(tenantId)
  let customers = 0
  let files = 0
  let failed = 0
  for (const r of rows.filter((x) => x.due)) {
    const paths = await listFolder(admin, `${tenantId}/${r.customerId}`)
    if (paths.length > 0) {
      const { error } = await admin.storage.from(CUSTOMER_DOCUMENTS_BUCKET).remove(paths)
      if (error) {
        failed++
        continue
      }
    }
    const now = new Date().toISOString()
    await admin
      .from('customer_documents')
      .update({ purged_at: now })
      .eq('tenant_id', tenantId)
      .eq('customer_id', r.customerId)
      .is('purged_at', null)
    await admin
      .from('customers')
      .update({ files_purged_at: now, photo_url: null })
      .eq('tenant_id', tenantId)
      .eq('id', r.customerId)
    await logAudit({
      tenantId,
      userId,
      action: 'purge_files',
      tableName: 'customers',
      recordId: r.customerId,
      changes: { files: paths.length, deleted_at: r.deletedAt, due_on: r.on },
    })
    customers++
    files += paths.length
  }
  return { customers, files, failed }
}
