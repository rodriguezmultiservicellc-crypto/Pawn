'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { LEAD_STATUSES } from '@/lib/sunbiz/config'
import { cleanSunbizConfig } from '@/lib/sunbiz/keywords'
import { runSunbizSync, type SunbizSyncResult } from '@/lib/sunbiz/sync'

/**
 * /admin/leads — Sunbiz leads (patches/0169). Superadmin only; the three
 * tables have RLS on with no policy, so every read / write is the admin
 * client AFTER requireSuperAdmin().
 */

const PATH = '/admin/leads'

export type LeadActionResult = { ok: true } | { ok: false; error: string }

/** "Sync now": a short batch so the request returns (Continue for more). */
export async function syncSunbizNowAction(): Promise<SunbizSyncResult> {
  await requireSuperAdmin()
  const result = await runSunbizSync({ maxFiles: 10, budgetMs: 45_000 })
  revalidatePath(PATH)
  return result
}

const idSchema = z.string().uuid()

export async function updateLeadStatusAction(id: string, status: string): Promise<LeadActionResult> {
  const { userId } = await requireSuperAdmin()
  const s = z.enum(LEAD_STATUSES).safeParse(status)
  if (!idSchema.safeParse(id).success || !s.success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('sunbiz_leads')
    .update({ lead_status: s.data, updated_by: userId, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { ok: false, error: 'save_failed' }
  revalidatePath(PATH)
  return { ok: true }
}

export async function updateLeadNotesAction(id: string, notes: string): Promise<LeadActionResult> {
  const { userId } = await requireSuperAdmin()
  const n = z.string().max(4000).safeParse(notes)
  if (!idSchema.safeParse(id).success || !n.success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('sunbiz_leads')
    .update({ notes: n.data.trim() || null, updated_by: userId, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { ok: false, error: 'save_failed' }
  revalidatePath(PATH)
  return { ok: true }
}

/**
 * A lead is a public company record, not a financial one (rule 2 is about
 * tickets / sales / stock) — removing a wrong match is a real delete, as in
 * Luna Azul. A deleted company comes back only if a later file re-matches it.
 */
export async function deleteLeadAction(id: string): Promise<LeadActionResult> {
  await requireSuperAdmin()
  if (!idSchema.safeParse(id).success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient().from('sunbiz_leads').delete().eq('id', id)
  if (error) return { ok: false, error: 'save_failed' }
  revalidatePath(PATH)
  return { ok: true }
}

export async function saveSunbizConfigAction(input: {
  enabledLabels: string[]
  customTerms: string[]
  syncStartDate: string
}): Promise<LeadActionResult> {
  const { userId } = await requireSuperAdmin()
  const clean = cleanSunbizConfig(input)
  if (!clean) return { ok: false, error: 'invalid_config' }
  const { error } = await createAdminClient()
    .from('sunbiz_lead_settings')
    .upsert({
      id: true,
      enabled_labels: clean.enabledLabels,
      custom_terms: clean.customTerms,
      sync_start_date: clean.syncStartDate,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    })
  if (error) return { ok: false, error: 'save_failed' }
  revalidatePath(PATH)
  return { ok: true }
}

/**
 * Re-scan: forget the files read since the start date, then read one batch
 * again with today's keywords. Existing leads stay (doc_number conflict);
 * only companies that now match are added.
 */
export async function rescanSunbizAction(): Promise<SunbizSyncResult> {
  await requireSuperAdmin()
  const admin = createAdminClient()
  const { data: cfg } = await admin.from('sunbiz_lead_settings').select('sync_start_date').eq('id', true).maybeSingle()
  const from = (cfg?.sync_start_date ?? '2026-11-01').replaceAll('-', '')
  // File names are yyyymmddc.txt, so a text compare is a date compare.
  await admin.from('sunbiz_processed_files').delete().gte('filename', `${from}c.txt`)
  const result = await runSunbizSync({ maxFiles: 10, budgetMs: 45_000 })
  revalidatePath(PATH)
  return result
}
