import 'server-only'
import { createWriteStream, promises as fsp } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import archiver from 'archiver'
import { createAdminClient } from '@/lib/supabase/admin'
import { REPORT_PAGE } from '@/lib/reports/all-rows'
import { EXCLUDED_TABLES, SKIPPED_BUCKETS, TENANT_IDENTITY_COLUMNS, exportReadme, tableCsv } from './spec'

/**
 * The shop's data export (patches/0201-0202; Eddy, 2026-12-04). One job at a
 * time per store (unique index). A job is QUEUED by the owner (Settings →
 * Data) or by closing the store (setTenantActiveAction), RUN right after the
 * request (after()) and by the cron (/api/cron/data-exports) as a backstop,
 * and DOWNLOADED through a 1-hour signed URL (rule 12). Callers check the
 * role first; everything here is the service role.
 */

const BUCKET = 'data-exports'
/**
 * Rows per page = the API's answer cap (1,000, as for every list — rule 22).
 * A page of fewer rows is the end of the table; asking for more than the cap
 * made every page "short" and stopped each table at 1,000 rows.
 */
const PAGE = REPORT_PAGE
/** A job still "running" after this died with its function: failed, the next can start. */
const STALE_MINUTES = 20

type Admin = ReturnType<typeof createAdminClient>
export type ExportReason = 'owner_request' | 'store_closed'

export type ExportJob = {
  id: string
  reason: ExportReason
  status: 'queued' | 'running' | 'done' | 'failed'
  requestedAt: string
  completedAt: string | null
  sizeBytes: number | null
  rows: number | null
  files: number | null
  error: string | null
}

/** Queue an export; when one is already queued / running, that one is returned. */
export async function queueExport(
  tenantId: string,
  reason: ExportReason,
  requestedBy: string | null,
): Promise<{ jobId: string; existing: boolean }> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('data_export_jobs')
    .insert({ tenant_id: tenantId, reason, requested_by: requestedBy })
    .select('id')
    .single()
  if (data) return { jobId: data.id, existing: false }
  // 23505 = the store already has an open export.
  if (error?.code === '23505') {
    const { data: open } = await admin
      .from('data_export_jobs')
      .select('id')
      .eq('tenant_id', tenantId)
      .in('status', ['queued', 'running'])
      .maybeSingle()
    if (open) return { jobId: open.id, existing: true }
  }
  throw new Error(`data export not queued: ${error?.message ?? 'unknown'}`)
}

export async function listExports(tenantId: string, limit = 10): Promise<ExportJob[]> {
  const { data, error } = await createAdminClient()
    .from('data_export_jobs')
    .select('id, reason, status, requested_at, completed_at, file_size_bytes, row_count, file_count, error')
    .eq('tenant_id', tenantId)
    .order('requested_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`data exports not read: ${error.message}`)
  return (data ?? []).map((j) => ({
    id: j.id,
    reason: j.reason as ExportReason,
    status: j.status as ExportJob['status'],
    requestedAt: j.requested_at,
    completedAt: j.completed_at,
    sizeBytes: j.file_size_bytes,
    rows: j.row_count,
    files: j.file_count,
    error: j.error,
  }))
}

/** A 1-hour link to a finished export of THIS store (rule 12), or null. */
export async function exportDownloadUrl(tenantId: string, jobId: string): Promise<string | null> {
  const admin = createAdminClient()
  const { data: job } = await admin
    .from('data_export_jobs')
    .select('file_path, status')
    .eq('id', jobId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (!job?.file_path || job.status !== 'done') return null
  const { data } = await admin.storage.from(BUCKET).createSignedUrl(job.file_path, 3600, { download: true })
  return data?.signedUrl ?? null
}

/** Cron backstop: fail stale runs, then run the oldest queued job (one per call). */
export async function runDueExports(): Promise<{ failedStale: number; ran: string | null }> {
  const admin = createAdminClient()
  const staleBefore = new Date(Date.now() - STALE_MINUTES * 60_000).toISOString()
  const { data: stale } = await admin
    .from('data_export_jobs')
    .update({ status: 'failed', error: 'stopped before it finished', completed_at: new Date().toISOString() })
    .eq('status', 'running')
    .lt('started_at', staleBefore)
    .select('id')
  const { data: next } = await admin
    .from('data_export_jobs')
    .select('id')
    .eq('status', 'queued')
    .order('requested_at')
    .limit(1)
    .maybeSingle()
  if (next) await runExport(next.id)
  return { failedStale: stale?.length ?? 0, ran: next?.id ?? null }
}

/** Build one export. Claims the job (queued → running) so it runs once. */
export async function runExport(jobId: string): Promise<void> {
  const admin = createAdminClient()
  const { data: job } = await admin
    .from('data_export_jobs')
    .update({ status: 'running', started_at: new Date().toISOString() })
    .eq('id', jobId)
    .eq('status', 'queued')
    .select('id, tenant_id')
    .maybeSingle()
  if (!job) return

  const zipPath = join(tmpdir(), `export-${job.id}.zip`)
  try {
    const result = await buildZip(admin, job.tenant_id, zipPath)
    const body = await fsp.readFile(zipPath)
    const filePath = `${job.tenant_id}/${job.id}.zip`
    const { error: upErr } = await admin.storage.from(BUCKET).upload(filePath, body, { contentType: 'application/zip', upsert: true })
    if (upErr) throw new Error(`upload: ${upErr.message}`)
    await admin
      .from('data_export_jobs')
      .update({
        status: 'done',
        completed_at: new Date().toISOString(),
        file_path: filePath,
        file_size_bytes: body.length,
        row_count: result.rows,
        file_count: result.files,
      })
      .eq('id', job.id)
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 2000)
    console.error('[data-export] failed', job.id, msg)
    await admin.from('data_export_jobs').update({ status: 'failed', error: msg, completed_at: new Date().toISOString() }).eq('id', job.id)
  } finally {
    await fsp.rm(zipPath, { force: true })
  }
}

async function buildZip(admin: Admin, tenantId: string, zipPath: string): Promise<{ rows: number; files: number }> {
  const out = createWriteStream(zipPath)
  const archive = archiver('zip', { zlib: { level: 6 } })
  const done = new Promise<void>((resolve, reject) => {
    out.on('close', () => resolve())
    archive.on('error', reject)
    out.on('error', reject)
  })
  archive.pipe(out)

  const { data: tenant, error: tErr } = await admin.from('tenants').select(TENANT_IDENTITY_COLUMNS.join(', ')).eq('id', tenantId).maybeSingle()
  if (tErr || !tenant) throw new Error(`store not read: ${tErr?.message ?? 'missing'}`)
  const t = tenant as unknown as Record<string, unknown>
  archive.append(tableCsv('tenants', [t]), { name: 'tables/store.csv' })

  // Every table with tenant_id, but the secret / Sol Jewelry Suite ones.
  const { data: tableRows, error: listErr } = await admin.rpc('data_export_tables')
  if (listErr) throw new Error(`tables not listed: ${listErr.message}`)
  const tables = ((tableRows ?? []) as Array<{ table_name: string }>).map((r) => r.table_name).filter((n) => !EXCLUDED_TABLES.has(n))
  const counts: Array<{ table: string; rows: number }> = []
  let rows = 0
  for (const table of tables) {
    const all: Record<string, unknown>[] = []
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await admin.rpc('data_export_page', { p_table: table, p_tenant_id: tenantId, p_offset: offset, p_limit: PAGE })
      if (error) throw new Error(`${table}: ${error.message}`)
      const page = (data ?? []) as Record<string, unknown>[]
      all.push(...page)
      if (page.length < PAGE) break
    }
    archive.append(tableCsv(table, all), { name: `tables/${table}.csv` })
    counts.push({ table, rows: all.length })
    rows += all.length
  }

  // Every file under <tenant>/ in every bucket (but the exports themselves).
  const { data: buckets, error: bErr } = await admin.storage.listBuckets()
  if (bErr) throw new Error(`buckets not listed: ${bErr.message}`)
  let files = 0
  for (const b of buckets ?? []) {
    if (SKIPPED_BUCKETS.has(b.id)) continue
    for (const path of await listFiles(admin, b.id, tenantId)) {
      const { data: blob, error } = await admin.storage.from(b.id).download(path)
      if (error || !blob) throw new Error(`file ${b.id}/${path}: ${error?.message ?? 'missing'}`)
      archive.append(Buffer.from(await blob.arrayBuffer()), { name: `files/${b.id}/${path.slice(tenantId.length + 1)}` })
      files++
    }
  }

  archive.append(
    exportReadme({ storeName: String(t.dba || t.name || ''), madeAt: new Date().toISOString(), tables: counts, files }),
    { name: 'README.md' },
  )
  await archive.finalize()
  await done
  return { rows, files }
}

/** Every file path under `prefix/` in a bucket (folders walked, 1,000 a page). */
async function listFiles(admin: Admin, bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = []
  const folders = [prefix]
  while (folders.length) {
    const dir = folders.pop()!
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.storage.from(bucket).list(dir, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } })
      if (error) throw new Error(`list ${bucket}/${dir}: ${error.message}`)
      for (const e of data ?? []) {
        // A folder comes back with no id.
        if (e.id === null) folders.push(`${dir}/${e.name}`)
        else out.push(`${dir}/${e.name}`)
      }
      if ((data ?? []).length < 1000) break
    }
  }
  return out
}
