import 'server-only'

/**
 * Text campaigns — reads and the person's writes (patches/0310, rule 83).
 * Called ONLY after requirePermission(tenant, 'customers.text_campaigns').
 * Every status change is a database function; a draft's words and list are
 * written here while it is a draft (the guard refuses anything else).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { buildCampaignAudience } from './audience-server'
import { loadCreditSettings } from './credit-server'
import { cleanAudienceFilter, cleanCampaign, DEFAULT_FILTER, toCents, type AudienceFilter, type AudienceResult, type CampaignError, type CampaignStatus, type PausedReason } from './model'

export type CampaignCounts = { queued: number; sending: number; sent: number; failed: number; skipped: number; unknown: number; chargedCents: number }

export type CampaignRow = {
  id: string
  name: string
  body_en: string
  body_es: string | null
  parts_en: number
  parts_es: number | null
  status: CampaignStatus
  paused_reason: PausedReason | null
  rate_per_part: string | null
  audience: AudienceFilter
  audience_built_at: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
  stopped_at: string | null
  counts: CampaignCounts
}

const EMPTY_COUNTS: CampaignCounts = { queued: 0, sending: 0, sent: 0, failed: 0, skipped: 0, unknown: 0, chargedCents: 0 }

const COLUMNS =
  'id, name, body_en, body_es, parts_en, parts_es, status, paused_reason, rate_per_part, audience, audience_built_at, created_at, started_at, finished_at, stopped_at'

async function countsFor(tenantId: string, ids: string[]): Promise<Map<string, CampaignCounts>> {
  const out = new Map<string, CampaignCounts>()
  if (!ids.length) return out
  const { data, error } = await createAdminClient().rpc('text_campaign_counts', { p_tenant: tenantId, p_campaigns: ids })
  if (error) throw new Error(`text_campaign_counts: ${error.message}`)
  for (const r of data ?? []) {
    out.set(r.campaign_id, {
      queued: r.queued,
      sending: r.sending,
      sent: r.sent,
      failed: r.failed,
      skipped: r.skipped,
      unknown: r.unknown,
      chargedCents: toCents(r.charged as unknown as string) ?? 0,
    })
  }
  return out
}

function shape(r: Record<string, unknown>, counts: Map<string, CampaignCounts>): CampaignRow {
  return {
    ...(r as unknown as CampaignRow),
    rate_per_part: r.rate_per_part == null ? null : String(r.rate_per_part),
    audience: cleanAudienceFilter(r.audience ?? DEFAULT_FILTER),
    counts: counts.get(String(r.id)) ?? EMPTY_COUNTS,
  }
}

/** The store's campaigns, newest first. null = could not be read. */
export async function listCampaigns(tenantId: string): Promise<CampaignRow[] | null> {
  try {
    const { data, error } = await createAdminClient().from('text_campaigns').select(COLUMNS).eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(200)
    if (error) throw new Error(error.message)
    const counts = await countsFor(tenantId, (data ?? []).map((r) => r.id))
    return (data ?? []).map((r) => shape(r as unknown as Record<string, unknown>, counts))
  } catch (e) {
    console.error('[campaigns] list', e instanceof Error ? e.message : e)
    return null
  }
}

export async function loadCampaign(tenantId: string, id: string): Promise<CampaignRow | null | 'error'> {
  try {
    const { data, error } = await createAdminClient().from('text_campaigns').select(COLUMNS).eq('tenant_id', tenantId).eq('id', id).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    return shape(data as unknown as Record<string, unknown>, await countsFor(tenantId, [id]))
  } catch (e) {
    console.error('[campaigns] load', e instanceof Error ? e.message : e)
    return 'error'
  }
}

export type RecipientLine = {
  id: string
  customer_id: string
  name: string
  phone: string
  language: 'en' | 'es'
  status: string
  skip_reason: string | null
  parts: number | null
  charged: string | null
  error: string | null
  sent_at: string | null
}

/** The campaign's list with each text's result (newest results first, ≤ 1,000). */
export async function loadRecipients(tenantId: string, campaignId: string): Promise<RecipientLine[] | null> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('text_campaign_recipients')
    .select('id, customer_id, phone, language, status, skip_reason, parts, charged, error, sent_at, customers(first_name, last_name)')
    .eq('tenant_id', tenantId)
    .eq('campaign_id', campaignId)
    .order('updated_at', { ascending: false })
    .order('id')
    .limit(1000)
  if (error) {
    console.error('[campaigns] recipients', error.message)
    return null
  }
  return (data ?? []).map((r) => {
    const c = r.customers as unknown as { first_name: string; last_name: string } | null
    return {
      id: r.id,
      customer_id: r.customer_id,
      name: c ? `${c.first_name} ${c.last_name}`.trim() : '',
      phone: r.phone,
      language: r.language === 'es' ? 'es' : 'en',
      status: r.status,
      skip_reason: r.skip_reason,
      parts: r.parts,
      charged: r.charged == null ? null : String(r.charged),
      error: r.error,
      sent_at: r.sent_at,
    }
  })
}

export async function storeNameOf(tenantId: string): Promise<string> {
  const { data } = await createAdminClient().from('tenants').select('name, dba').eq('id', tenantId).maybeSingle()
  return data?.dba?.trim() || data?.name || ''
}

export type CampaignPageContext = {
  /** The name every text starts with (campaignWords). */
  storeName: string
  /** Sol's rate per part now (a started campaign shows its own frozen rate). */
  rate: string | null
  /** Salesperson filter: only with the Sales CRM on. */
  staff: Array<{ id: string; name: string }> | null
  /** Earlier campaigns a list may leave out (started ones). */
  earlier: Array<{ id: string; name: string }>
}

/** What the writer and the list builder need around one campaign. */
export async function loadCampaignContext(tenantId: string, exceptId: string | null): Promise<CampaignPageContext> {
  const admin = createAdminClient()
  const [{ data: tenant }, settings, { data: earlier }] = await Promise.all([
    admin.from('tenants').select('name, dba, has_clienteling').eq('id', tenantId).maybeSingle(),
    loadCreditSettings(),
    admin.from('text_campaigns').select('id, name').eq('tenant_id', tenantId).neq('status', 'draft').order('started_at', { ascending: false }).limit(50),
  ])
  let staff: CampaignPageContext['staff'] = null
  if (tenant?.has_clienteling) {
    const { data: members } = await admin
      .from('user_tenants')
      .select('user_id, profiles(full_name, username)')
      .eq('tenant_id', tenantId)
      .eq('is_active', true)
      .neq('role', 'client')
    staff = (members ?? [])
      .map((m) => {
        const p = m.profiles as unknown as { full_name: string | null; username: string | null } | null
        return { id: m.user_id, name: p?.full_name?.trim() || p?.username?.trim() || '' }
      })
      .filter((m) => m.name)
      .sort((x, y) => x.name.localeCompare(y.name))
  }
  return {
    storeName: tenant?.dba?.trim() || tenant?.name || '',
    rate: settings?.ratePerPart ?? null,
    staff,
    earlier: (earlier ?? []).filter((c) => c.id !== exceptId),
  }
}

export type SaveResult = { ok: true; id: string } | { ok: false; error: CampaignError | 'not_draft' | 'failed'; field?: string }

/** Create a draft, or change a draft's name and words (and their parts). */
export async function saveDraft(
  tenantId: string,
  userId: string,
  id: string | null,
  input: { name: string; bodyEn: string; bodyEs: string },
): Promise<SaveResult> {
  const clean = cleanCampaign(input, await storeNameOf(tenantId))
  if (!clean.ok) return clean
  const v = clean.value
  const row = { name: v.name, body_en: v.bodyEn, body_es: v.bodyEs, parts_en: v.partsEn, parts_es: v.partsEs, updated_by: userId }
  const admin = createAdminClient()
  const res = id
    ? await admin.from('text_campaigns').update(row).eq('tenant_id', tenantId).eq('id', id).eq('status', 'draft').select('id')
    : await admin.from('text_campaigns').insert({ ...row, tenant_id: tenantId, created_by: userId }).select('id')
  if (res.error) {
    console.error('[campaigns] save', res.error.message)
    return { ok: false, error: 'failed' }
  }
  const saved = res.data?.[0]?.id
  if (!saved) return { ok: false, error: 'not_draft' }
  await logAudit({ tenantId, userId, action: 'text_campaign_save', tableName: 'text_campaigns', recordId: saved, changes: { name: v.name, created: !id } })
  return { ok: true, id: saved }
}

export type AudienceSave = { ok: true; count: number; result: Omit<AudienceResult, 'rows'> & { considered: number } } | { ok: false; error: 'not_draft' | 'failed' }

/** Build the list from the filters and store it on the draft (replaces the old one). */
export async function saveAudience(tenantId: string, userId: string, id: string, rawFilter: unknown): Promise<AudienceSave> {
  const filter = cleanAudienceFilter(rawFilter)
  let built: AudienceResult & { considered: number }
  try {
    built = await buildCampaignAudience(tenantId, filter)
  } catch (e) {
    console.error('[campaigns] audience', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
  const { data, error } = await createAdminClient().rpc('text_campaign_set_audience', {
    p_tenant: tenantId,
    p_campaign: id,
    p_rows: built.rows,
    p_filter: filter,
    p_actor: userId,
  })
  if (error) {
    if (/text_campaign_not_draft/.test(error.message)) return { ok: false, error: 'not_draft' }
    console.error('[campaigns] set audience', error.message)
    return { ok: false, error: 'failed' }
  }
  const count = Number(data ?? 0)
  await logAudit({
    tenantId,
    userId,
    action: 'text_campaign_audience',
    tableName: 'text_campaigns',
    recordId: id,
    changes: { filter, recipients: count, left_out: built.leftOut, cut: built.cut },
  })
  const { rows: _rows, ...rest } = built
  return { ok: true, count, result: rest }
}

export type Quote = { recipients: number; parts: number; rate: string; costCents: number; cost: string; balanceCents: number; registrationOk: boolean }

export async function quoteCampaign(tenantId: string, id: string): Promise<Quote | null> {
  const { data, error } = await createAdminClient().rpc('text_campaign_quote', { p_tenant: tenantId, p_campaign: id })
  const q = data?.[0]
  if (error || !q) {
    if (error) console.error('[campaigns] quote', error.message)
    return null
  }
  return {
    recipients: q.recipients,
    parts: q.parts,
    rate: String(q.rate),
    cost: String(q.cost),
    costCents: toCents(q.cost as unknown as string) ?? 0,
    balanceCents: toCents(q.balance as unknown as string) ?? 0,
    registrationOk: q.registration_ok,
  }
}

export type StartError = 'not_draft' | 'audience_stale' | 'not_registered' | 'no_recipients' | 'cost_changed' | 'credit_short' | 'failed'

const START_ERRORS: StartError[] = ['not_draft', 'audience_stale', 'not_registered', 'no_recipients', 'cost_changed', 'credit_short']

/** Start: the cost the page showed (exact decimal from the quote) must still be the cost. */
export async function startCampaign(tenantId: string, userId: string, id: string, expectCost: string): Promise<{ ok: true } | { ok: false; error: StartError }> {
  if (!/^[0-9]+(\.[0-9]{1,4})?$/.test(expectCost)) return { ok: false, error: 'cost_changed' }
  const { data, error } = await createAdminClient().rpc('text_campaign_start', {
    p_tenant: tenantId,
    p_campaign: id,
    p_actor: userId,
    p_expect_cost: Number(expectCost),
  })
  if (error) {
    const code = /text_campaign_([a-z_]+)/.exec(error.message)?.[1] as StartError | undefined
    if (code && START_ERRORS.includes(code)) return { ok: false, error: code }
    console.error('[campaigns] start', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({ tenantId, userId, action: 'text_campaign_start', tableName: 'text_campaigns', recordId: id, changes: data as Record<string, unknown> })
  return { ok: true }
}

export type ControlError = 'changed' | 'not_registered' | 'bad_action' | 'failed'

export async function controlCampaign(
  tenantId: string,
  userId: string,
  id: string,
  action: 'pause' | 'resume' | 'stop',
  expect: CampaignStatus,
): Promise<{ ok: true; status: string } | { ok: false; error: ControlError }> {
  const { data, error } = await createAdminClient().rpc('text_campaign_control', {
    p_tenant: tenantId,
    p_campaign: id,
    p_action: action,
    p_expect: expect,
    p_actor: userId,
  })
  if (error) {
    const code = /text_campaign_([a-z_]+)/.exec(error.message)?.[1]
    if (code === 'changed' || code === 'not_registered' || code === 'bad_action') return { ok: false, error: code }
    console.error('[campaigns] control', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({ tenantId, userId, action: 'text_campaign_control', tableName: 'text_campaigns', recordId: id, changes: { action, from: expect, to: data } })
  return { ok: true, status: String(data) }
}

export async function deleteDraft(tenantId: string, userId: string, id: string): Promise<{ ok: true } | { ok: false; error: 'not_draft' | 'failed' }> {
  const { error } = await createAdminClient().rpc('text_campaign_delete_draft', { p_tenant: tenantId, p_campaign: id })
  if (error) {
    if (/text_campaign_not_draft/.test(error.message)) return { ok: false, error: 'not_draft' }
    console.error('[campaigns] delete', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({ tenantId, userId, action: 'text_campaign_delete', tableName: 'text_campaigns', recordId: id })
  return { ok: true }
}

/** Take one person off a DRAFT campaign's list (patches/0315). Caller: the permission check. */
export async function leaveOut(tenantId: string, userId: string, campaignId: string, recipientId: string): Promise<{ ok: true } | { ok: false; error: 'not_draft' | 'failed' }> {
  const { data, error } = await createAdminClient().rpc('text_campaign_leave_out', { p_tenant: tenantId, p_campaign: campaignId, p_recipient: recipientId })
  if (error) {
    if (/text_campaign_not_draft/.test(error.message)) return { ok: false, error: 'not_draft' }
    console.error('[campaigns] leave out', error.message)
    return { ok: false, error: 'failed' }
  }
  if (data !== true) return { ok: false, error: 'failed' }
  await logAudit({ tenantId, userId, action: 'text_campaign_leave_out', tableName: 'text_campaign_recipients', recordId: recipientId, changes: { campaign_id: campaignId } })
  return { ok: true }
}

/** Is the store's marketing registration ready (the page's banner)? null = unknown. */
export async function registrationReady(tenantId: string): Promise<boolean | null> {
  const { data, error } = await createAdminClient().rpc('text_campaign_registration_ok', { p_tenant: tenantId })
  return error ? null : data === true
}
