import 'server-only'

/**
 * A store's text campaign templates (patches/0316). Called after
 * requirePermission(tenant, 'customers.text_campaigns'). The words follow the
 * campaign's own rules (cleanCampaign); Sol's starters are code
 * (templates.ts), added by the screens.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { cleanCampaign, type CampaignError } from './model'
import { storeNameOf } from './server'
import type { CampaignTemplate } from './templates'

/** The store's own templates, A–Z (the screens add Sol's starters in the person's language). null = could not be read. */
export async function loadTemplates(tenantId: string): Promise<CampaignTemplate[] | null> {
  const { data, error } = await createAdminClient()
    .from('text_campaign_templates')
    .select('id, name, body_en, body_es')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('name')
    .limit(500)
  if (error) console.error('[campaigns.templates] load', error.message)
  return error ? null : (data ?? []).map((r) => ({ id: r.id, name: r.name, bodyEn: r.body_en, bodyEs: r.body_es, starter: false }))
}

export type TemplateSave = { ok: true; id: string } | { ok: false; error: CampaignError | 'not_found' | 'failed'; field?: string }

/** Add a template (id null) or change one of the store's. */
export async function saveTemplate(
  tenantId: string,
  userId: string,
  id: string | null,
  input: { name: string; bodyEn: string; bodyEs: string },
): Promise<TemplateSave> {
  const clean = cleanCampaign(input, await storeNameOf(tenantId))
  if (!clean.ok) return clean
  const v = clean.value
  const row = { name: v.name, body_en: v.bodyEn, body_es: v.bodyEs, updated_by: userId }
  const admin = createAdminClient()
  const res = id
    ? await admin.from('text_campaign_templates').update(row).eq('tenant_id', tenantId).eq('id', id).is('deleted_at', null).select('id')
    : await admin.from('text_campaign_templates').insert({ ...row, tenant_id: tenantId, created_by: userId }).select('id')
  if (res.error) {
    console.error('[campaigns.templates] save', res.error.message)
    return { ok: false, error: 'failed' }
  }
  const saved = res.data?.[0]?.id
  if (!saved) return { ok: false, error: 'not_found' }
  await logAudit({ tenantId, userId, action: 'text_campaign_template_save', tableName: 'text_campaign_templates', recordId: saved, changes: { name: v.name, created: !id } })
  return { ok: true, id: saved }
}

/** Remove one of the store's templates (kept, marked removed). Campaigns made from it are not touched. */
export async function removeTemplate(tenantId: string, userId: string, id: string): Promise<{ ok: true } | { ok: false; error: 'not_found' | 'failed' }> {
  const { data, error } = await createAdminClient()
    .from('text_campaign_templates')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId, updated_by: userId })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[campaigns.templates] remove', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data?.length) return { ok: false, error: 'not_found' }
  await logAudit({ tenantId, userId, action: 'text_campaign_template_remove', tableName: 'text_campaign_templates', recordId: id })
  return { ok: true }
}
