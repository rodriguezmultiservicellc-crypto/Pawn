import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { SUNBIZ_MAX_FILES_PER_RUN, type SunbizConfig } from './config'
import { buildActiveKeywords, DEFAULT_ENABLED_LABELS, matchName } from './keywords'
import { normalize, parseSunbizFile } from './parser'
import { SunbizSftp } from './sftp'
import { allRows } from '@/lib/reports/all-rows'

/**
 * The Sunbiz sync — the daily cron and the "Sync now" button both call it.
 * Service-role only (the three tables have RLS on with no policy); callers
 * check the superadmin first.
 *
 * Catch-up and safe to repeat: it reads the daily files dated on or after
 * the start date that have no sunbiz_processed_files row, oldest first.
 * Leads go in ON CONFLICT (doc_number) DO NOTHING, so reading a file again
 * (Re-scan) only ADDS companies that now match.
 */
export type SunbizSyncResult = {
  ok: boolean
  processedFiles: string[]
  totalRecords: number
  totalMatched: number
  totalInserted: number
  /** Files still to read (cap or time budget reached) — run again. */
  remainingFiles: number
  error?: string
}

type Admin = ReturnType<typeof createAdminClient>

export async function readSunbizConfig(admin: Admin): Promise<SunbizConfig> {
  const { data } = await admin
    .from('sunbiz_lead_settings')
    .select('enabled_labels, custom_terms, sync_start_date')
    .eq('id', true)
    .maybeSingle()
  return {
    enabledLabels: data?.enabled_labels ?? DEFAULT_ENABLED_LABELS,
    customTerms: data?.custom_terms ?? [],
    syncStartDate: data?.sync_start_date ?? '2026-11-01',
  }
}

export async function runSunbizSync(opts?: { maxFiles?: number; budgetMs?: number }): Promise<SunbizSyncResult> {
  const startedAt = Date.now()
  const maxFiles = opts?.maxFiles ?? SUNBIZ_MAX_FILES_PER_RUN
  const budgetMs = opts?.budgetMs ?? 240_000
  const admin = createAdminClient()
  const result: SunbizSyncResult = {
    ok: true,
    processedFiles: [],
    totalRecords: 0,
    totalMatched: 0,
    totalInserted: 0,
    remainingFiles: 0,
  }

  const config = await readSunbizConfig(admin)
  const keywords = buildActiveKeywords(config)
  if (keywords.length === 0) return { ...result, ok: false, error: 'no_keywords' }

  // One row per business day, read whole — in pages: past 1,000 files a
  // single read stops short, the oldest "unread" file is read again, its
  // ledger row already exists, and the run stopped on that file every day.
  let ledger: { filename: string }[]
  try {
    ledger = await allRows<{ filename: string }>('sunbiz_ledger', (from, to) =>
      admin.from('sunbiz_processed_files').select('filename').order('filename').range(from, to),
    )
  } catch (err) {
    return { ...result, ok: false, error: `ledger: ${err instanceof Error ? err.message : String(err)}` }
  }
  const done = new Set(ledger.map((r) => r.filename))

  const sftp = new SunbizSftp()
  try {
    await sftp.connect()
    const candidates = (await sftp.listDailyFiles()).filter(
      (f) => f.date >= config.syncStartDate && !done.has(f.name),
    )
    const batch = candidates.slice(0, maxFiles)
    result.remainingFiles = candidates.length - batch.length

    for (let i = 0; i < batch.length; i++) {
      const file = batch[i]!
      if (Date.now() - startedAt > budgetMs) {
        result.remainingFiles += batch.length - i
        break
      }
      const records = parseSunbizFile(await sftp.downloadBody(file.name))
      const rows = []
      for (const rec of records) {
        const hits = matchName(normalize(rec.name), keywords)
        if (hits.length === 0) continue
        rows.push({
          doc_number: rec.docNumber,
          name: rec.name,
          status_code: rec.statusCode || null,
          filing_type: rec.filingType || null,
          principal_address: rec.principalAddress || null,
          principal_city: rec.principalCity || null,
          principal_state: rec.principalState || null,
          principal_zip: rec.principalZip || null,
          mailing_address: rec.mailingAddress || null,
          mailing_city: rec.mailingCity || null,
          file_date: rec.fileDate,
          source_file: file.name,
          matched_keywords: hits,
        })
      }

      let inserted = 0
      if (rows.length > 0) {
        // ON CONFLICT DO NOTHING; the select returns only the new leads.
        const { data: landed, error } = await admin
          .from('sunbiz_leads')
          .upsert(rows, { onConflict: 'doc_number', ignoreDuplicates: true })
          .select('id')
        if (error) {
          result.ok = false
          result.error = `${file.name}: ${error.message}`
          result.remainingFiles += batch.length - i
          break
        }
        inserted = landed?.length ?? 0
      }

      const { error: markError } = await admin.from('sunbiz_processed_files').insert({
        filename: file.name,
        records_count: records.length,
        matched_count: rows.length,
        inserted_count: inserted,
      })
      if (markError && markError.code !== '23505') {
        // (23505 = this file is already in the ledger: nothing to mark.)
        // The leads landed; a re-run reads this file again and the
        // doc_number conflict absorbs them.
        result.ok = false
        result.error = `${file.name}: ${markError.message}`
        result.remainingFiles += batch.length - i
        break
      }
      result.processedFiles.push(file.name)
      result.totalRecords += records.length
      result.totalMatched += rows.length
      result.totalInserted += inserted
    }
  } catch (err) {
    result.ok = false
    result.error = err instanceof Error ? err.message : String(err)
  } finally {
    await sftp.end()
  }
  return result
}
