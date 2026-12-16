import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { readSunbizConfig } from '@/lib/sunbiz/sync'
import { SUNBIZ_KEYWORD_CATALOG } from '@/lib/sunbiz/keywords'
import LeadsContent, { type LeadRow, type ProcessedFileRow } from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin/leads — Sunbiz leads (patches/0169): new Florida companies whose
 * name matches the keywords (pawn, jewelry…), to sell Sol Jewelry Suite to.
 * Platform data, superadmin only, read with the admin client.
 */
export default async function AdminLeadsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')

  const admin = createAdminClient()
  const [{ data: leads }, { data: files }, config, { data: inCrm }] = await Promise.all([
    admin
      .from('sunbiz_leads')
      .select(
        'id, doc_number, name, status_code, filing_type, principal_address, principal_city, principal_zip, mailing_address, mailing_city, file_date, source_file, matched_keywords, lead_status, notes, created_at',
      )
      .order('created_at', { ascending: false })
      .order('name')
      .limit(2000),
    admin
      .from('sunbiz_processed_files')
      .select('filename, processed_at, records_count, matched_count, inserted_count')
      .order('filename', { ascending: false })
      .limit(12),
    readSunbizConfig(admin),
    // Which leads are already in the CRM (patches/0171).
    admin.from('crm_leads').select('id, sunbiz_lead_id').not('sunbiz_lead_id', 'is', null).is('deleted_at', null).limit(5000),
  ])
  const crmBySunbiz: Record<string, string> = {}
  for (const r of inCrm ?? []) if (r.sunbiz_lead_id) crmBySunbiz[r.sunbiz_lead_id] = r.id

  return (
    <LeadsContent
      leads={(leads ?? []) as LeadRow[]}
      files={(files ?? []) as ProcessedFileRow[]}
      config={config}
      crmBySunbiz={crmBySunbiz}
      catalog={SUNBIZ_KEYWORD_CATALOG.map((k) => ({ label: k.label, core: k.core }))}
    />
  )
}
