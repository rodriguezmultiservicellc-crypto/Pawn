'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  CONTACT_KINDS,
  CRM_ACTIVITY_KINDS,
  CRM_OUTCOMES,
  CRM_PRIORITIES,
  CRM_SOURCES,
  CRM_STAGES,
  type CrmActivityKind,
  type CrmStage,
} from '@/lib/crm/model'
import {
  LETTER_KINDS,
  LETTER_LANGUAGES,
  LETTER_SOURCES,
  LETTER_TITLE_MAX,
  cleanLetterBody,
  hasPlaceholder,
  missingAddress,
  recipientLines,
  unknownVariables,
} from '@/lib/crm/letters'
import { letterToday } from '@/lib/crm/letters-server'

/**
 * Sales CRM (patches/0171). Superadmin only; the three tables have RLS on
 * with no policy, so every read / write is the admin client AFTER
 * requireSuperAdmin(). The activity timeline is the CRM's own history (who,
 * when, what) — platform data has no tenant for audit_log.
 */

export type CrmResult = { ok: true } | { ok: false; error: string }

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null))
const optMoney = z
  .union([z.literal(''), z.null(), z.undefined(), z.coerce.number().min(0).max(100_000_000)])
  .transform((v) => (v === '' || v == null ? null : v))
const optDate = z
  .union([z.literal(''), z.null(), z.undefined(), z.iso.date()])
  .transform((v) => (v ? v : null))
const optInstant = z
  .union([z.literal(''), z.null(), z.undefined(), z.iso.datetime({ offset: true })])
  .transform((v) => (v ? v : null))

const leadFields = z.object({
  company_name: z.string().trim().min(1).max(200),
  contact_name: opt(120),
  contact_title: opt(80),
  phone: opt(40),
  email: opt(200),
  website: opt(300),
  address: opt(300),
  city: opt(100),
  state: opt(40),
  zip: opt(20),
  source: z.enum(CRM_SOURCES),
  priority: z.enum(CRM_PRIORITIES),
  owner_id: z.uuid().nullish().transform((v) => v ?? null),
  estimated_value: optMoney,
  expected_close_date: optDate,
  next_follow_up_at: optInstant,
  do_not_contact: z.boolean(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20),
  notes: opt(8000),
})
export type CrmLeadInput = z.input<typeof leadFields>

const PATH = '/admin/crm'

function refresh(id?: string) {
  revalidatePath(PATH)
  if (id) revalidatePath(`${PATH}/${id}`)
}

/** "Add to CRM" on a Sunbiz lead: one CRM lead per Sunbiz lead (returns the existing one). */
export async function addSunbizLeadToCrmAction(sunbizLeadId: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(sunbizLeadId).success) return { ok: false, error: 'invalid' }
  const admin = createAdminClient()

  const { data: existing } = await admin.from('crm_leads').select('id').eq('sunbiz_lead_id', sunbizLeadId).maybeSingle()
  if (existing) return { ok: true, id: existing.id }

  const { data: s } = await admin
    .from('sunbiz_leads')
    .select('id, doc_number, name, principal_address, principal_city, principal_state, principal_zip, file_date, matched_keywords, notes')
    .eq('id', sunbizLeadId)
    .maybeSingle()
  if (!s) return { ok: false, error: 'not_found' }

  const { data: lead, error } = await admin
    .from('crm_leads')
    .insert({
      sunbiz_lead_id: s.id,
      company_name: s.name.slice(0, 200),
      address: s.principal_address,
      city: s.principal_city,
      // The daily files leave the state blank; they are Florida filings.
      state: s.principal_state || 'FL',
      zip: s.principal_zip,
      source: 'sunbiz',
      owner_id: userId,
      tags: s.matched_keywords.slice(0, 20),
      notes: s.notes,
      created_by: userId,
      updated_by: userId,
    })
    .select('id')
    .single()
  if (error || !lead) {
    // Two clicks at once: the unique sunbiz_lead_id kept one.
    const { data: again } = await admin.from('crm_leads').select('id').eq('sunbiz_lead_id', sunbizLeadId).maybeSingle()
    if (again) return { ok: true, id: again.id }
    return { ok: false, error: 'save_failed' }
  }
  await admin.from('crm_activities').insert({
    lead_id: lead.id,
    kind: 'note',
    subject: `Added from Sunbiz · ${s.doc_number}${s.file_date ? ` · filed ${s.file_date}` : ''}`,
    created_by: userId,
  })
  revalidatePath('/admin/leads')
  refresh()
  return { ok: true, id: lead.id }
}

export async function createCrmLeadAction(input: CrmLeadInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { userId } = await requireSuperAdmin()
  const v = leadFields.safeParse(input)
  if (!v.success) return { ok: false, error: 'invalid' }
  const { data, error } = await createAdminClient()
    .from('crm_leads')
    .insert({ ...v.data, created_by: userId, updated_by: userId })
    .select('id')
    .single()
  if (error || !data) return { ok: false, error: 'save_failed' }
  refresh()
  return { ok: true, id: data.id }
}

export async function updateCrmLeadAction(id: string, input: CrmLeadInput): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  const v = leadFields.safeParse(input)
  if (!z.uuid().safeParse(id).success || !v.success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('crm_leads')
    .update({ ...v.data, updated_by: userId, updated_at: new Date().toISOString() })
    .eq('id', id)
    .is('deleted_at', null)
  if (error) return { ok: false, error: 'save_failed' }
  refresh(id)
  return { ok: true }
}

const stageSchema = z.object({
  stage: z.enum(CRM_STAGES),
  won_at: optDate,
  won_amount: optMoney,
  lost_reason: opt(500),
})

/**
 * Move a lead to another stage; the move is written to the timeline. Won
 * keeps the sale date and amount (and logs the sale); Lost keeps why.
 */
export async function setCrmStageAction(id: string, input: z.input<typeof stageSchema>): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  const v = stageSchema.safeParse(input)
  if (!z.uuid().safeParse(id).success || !v.success) return { ok: false, error: 'invalid' }
  const admin = createAdminClient()
  const { data: lead } = await admin.from('crm_leads').select('stage').eq('id', id).is('deleted_at', null).maybeSingle()
  if (!lead) return { ok: false, error: 'not_found' }
  const r = await moveStage(admin, id, lead.stage as CrmStage, v.data, userId)
  if (!r.ok) return r
  refresh(id)
  return { ok: true }
}

async function moveStage(
  admin: ReturnType<typeof createAdminClient>,
  id: string,
  from: CrmStage,
  to: z.output<typeof stageSchema>,
  userId: string,
): Promise<CrmResult> {
  if (from === to.stage && to.stage !== 'won' && to.stage !== 'lost') return { ok: true }
  const now = new Date().toISOString()
  const wonAt = to.stage === 'won' ? to.won_at ?? now.slice(0, 10) : null
  const { error } = await admin
    .from('crm_leads')
    .update({
      stage: to.stage,
      stage_changed_at: from === to.stage ? undefined : now,
      won_at: wonAt,
      won_amount: to.stage === 'won' ? to.won_amount : null,
      lost_reason: to.stage === 'lost' ? to.lost_reason : null,
      next_follow_up_at: to.stage === 'won' || to.stage === 'lost' ? null : undefined,
      updated_by: userId,
      updated_at: now,
    })
    .eq('id', id)
  if (error) return { ok: false, error: 'save_failed' }
  if (from !== to.stage) {
    await admin.from('crm_activities').insert({
      lead_id: id,
      kind: 'stage_change',
      from_stage: from,
      to_stage: to.stage,
      body: to.stage === 'lost' ? to.lost_reason : null,
      created_by: userId,
    })
  }
  return { ok: true }
}

const activitySchema = z.object({
  kind: z.enum(CRM_ACTIVITY_KINDS),
  direction: z.enum(['outbound', 'inbound']).nullish().transform((v) => v ?? null),
  outcome: z.enum(CRM_OUTCOMES).nullish().transform((v) => v ?? null),
  subject: opt(200),
  body: opt(8000),
  occurred_at: z.iso.datetime({ offset: true }),
  duration_min: z
    .union([z.literal(''), z.null(), z.undefined(), z.coerce.number().int().min(0).max(1440)])
    .transform((v) => (v === '' || v == null ? null : v)),
  amount: optMoney,
  /** Also set the lead's next follow-up (and a task for it). */
  follow_up_at: optInstant,
})
export type CrmActivityInput = z.input<typeof activitySchema>

/**
 * Log a call / email / text / flyer / mailer / visit / meeting / demo /
 * note / sale. A first contact moves a New lead to Contacted; a sale moves
 * it to Won with that date and amount. A follow-up time sets the lead's
 * next follow-up and adds a task.
 */
export async function logCrmActivityAction(leadId: string, input: CrmActivityInput): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  const v = activitySchema.safeParse(input)
  if (!z.uuid().safeParse(leadId).success || !v.success) return { ok: false, error: 'invalid' }
  const a = v.data
  const admin = createAdminClient()
  const { data: lead } = await admin.from('crm_leads').select('stage').eq('id', leadId).is('deleted_at', null).maybeSingle()
  if (!lead) return { ok: false, error: 'not_found' }

  const { error } = await admin.from('crm_activities').insert({
    lead_id: leadId,
    kind: a.kind,
    direction: a.direction,
    outcome: a.outcome,
    subject: a.subject,
    body: a.body,
    occurred_at: a.occurred_at,
    duration_min: a.duration_min,
    amount: a.kind === 'sale' ? a.amount : null,
    created_by: userId,
  })
  if (error) return { ok: false, error: 'save_failed' }

  const stage = lead.stage as CrmStage
  if (a.kind === 'sale') {
    await moveStage(admin, leadId, stage, { stage: 'won', won_at: a.occurred_at.slice(0, 10), won_amount: a.amount, lost_reason: null }, userId)
  } else if (stage === 'new' && CONTACT_KINDS.includes(a.kind as CrmActivityKind)) {
    await moveStage(admin, leadId, stage, { stage: 'contacted', won_at: null, won_amount: null, lost_reason: null }, userId)
  }

  if (a.follow_up_at && a.kind !== 'sale') {
    await admin
      .from('crm_leads')
      .update({ next_follow_up_at: a.follow_up_at, updated_by: userId, updated_at: new Date().toISOString() })
      .eq('id', leadId)
    await admin.from('crm_tasks').insert({
      lead_id: leadId,
      title: `Follow up (${a.kind})`,
      due_at: a.follow_up_at,
      assigned_to: userId,
      created_by: userId,
    })
  }
  refresh(leadId)
  return { ok: true }
}

/** A mistake is removed from the timeline (kept with deleted_at, never edited). */
export async function removeCrmActivityAction(activityId: string, leadId: string): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(activityId).success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('crm_activities')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq('id', activityId)
    .neq('kind', 'stage_change')
  if (error) return { ok: false, error: 'save_failed' }
  refresh(leadId)
  return { ok: true }
}

const taskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  due_at: z.iso.datetime({ offset: true }),
  assigned_to: z.uuid().nullish().transform((v) => v ?? null),
})

export async function addCrmTaskAction(leadId: string, input: z.input<typeof taskSchema>): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  const v = taskSchema.safeParse(input)
  if (!z.uuid().safeParse(leadId).success || !v.success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('crm_tasks')
    .insert({ lead_id: leadId, ...v.data, assigned_to: v.data.assigned_to ?? userId, created_by: userId })
  if (error) return { ok: false, error: 'save_failed' }
  refresh(leadId)
  return { ok: true }
}

export async function setCrmTaskDoneAction(taskId: string, leadId: string, done: boolean): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(taskId).success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('crm_tasks')
    .update(done ? { done_at: new Date().toISOString(), done_by: userId } : { done_at: null, done_by: null })
    .eq('id', taskId)
  if (error) return { ok: false, error: 'save_failed' }
  refresh(leadId)
  return { ok: true }
}

export async function removeCrmTaskAction(taskId: string, leadId: string): Promise<CrmResult> {
  await requireSuperAdmin()
  if (!z.uuid().safeParse(taskId).success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('crm_tasks')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', taskId)
  if (error) return { ok: false, error: 'save_failed' }
  refresh(leadId)
  return { ok: true }
}

/** Soft delete (a wrong or duplicate lead); its timeline stays. */
export async function removeCrmLeadAction(id: string): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('crm_leads')
    .update({ deleted_at: new Date().toISOString(), updated_by: userId })
    .eq('id', id)
  if (error) return { ok: false, error: 'save_failed' }
  revalidatePath('/admin/leads')
  refresh()
  return { ok: true }
}

// ── Letters (patches/0294) ──────────────────────────────────────────────

export type CrmLetterResult =
  | { ok: true; id: string }
  | { ok: false; error: 'invalid' | 'not_found' | 'do_not_contact' | 'no_address' | 'placeholder' | 'printed' | 'save_failed' }

const letterSchema = z.object({
  id: z.uuid().nullish().transform((v) => v ?? null),
  kind: z.enum(LETTER_KINDS),
  language: z.enum(LETTER_LANGUAGES),
  source: z.enum(LETTER_SOURCES),
  template_id: z.uuid().nullish().transform((v) => v ?? null),
  title: z.string().trim().min(1).max(LETTER_TITLE_MAX),
  body: z.string(),
})
export type CrmLetterInput = z.input<typeof letterSchema>

/**
 * Save one prospect's letter (new, or changed while it has never been
 * printed). The words are what the person saw and approved in the editor —
 * template, AI draft or typed (rule 7). Refused: a lead marked do not
 * contact, a lead with no full mailing address, a `{{…}}` left in the text.
 * The recipient block and the date are stamped now and print as stamped.
 */
export async function saveCrmLetterAction(leadId: string, input: CrmLetterInput): Promise<CrmLetterResult> {
  const { userId } = await requireSuperAdmin()
  const v = letterSchema.safeParse(input)
  if (!z.uuid().safeParse(leadId).success || !v.success) return { ok: false, error: 'invalid' }
  const body = cleanLetterBody(v.data.body)
  if (!body) return { ok: false, error: 'invalid' }
  if (hasPlaceholder(body)) return { ok: false, error: 'placeholder' }

  const admin = createAdminClient()
  const { data: lead } = await admin
    .from('crm_leads')
    .select('company_name, contact_name, address, city, state, zip, do_not_contact')
    .eq('id', leadId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!lead) return { ok: false, error: 'not_found' }
  if (lead.do_not_contact) return { ok: false, error: 'do_not_contact' }
  if (missingAddress(lead).length > 0) return { ok: false, error: 'no_address' }

  const row = {
    kind: v.data.kind,
    language: v.data.language,
    source: v.data.source,
    template_id: v.data.template_id,
    title: v.data.title,
    body,
    recipient: recipientLines(lead),
    letter_date: letterToday(),
  }
  if (v.data.id) {
    const { data, error } = await admin
      .from('crm_letters')
      .update(row)
      .eq('id', v.data.id)
      .eq('lead_id', leadId)
      .is('deleted_at', null)
      .is('printed_at', null)
      .select('id')
    if (error) return { ok: false, error: 'save_failed' }
    // No row: it was printed (or removed) since the page was read.
    if (!data?.length) return { ok: false, error: 'printed' }
    refresh(leadId)
    return { ok: true, id: v.data.id }
  }
  const { data, error } = await admin
    .from('crm_letters')
    .insert({ ...row, lead_id: leadId, created_by: userId })
    .select('id')
    .single()
  if (error || !data) return { ok: false, error: 'save_failed' }
  refresh(leadId)
  return { ok: true, id: data.id }
}

/** Stamp a print (the first one freezes the letter's words — guard trigger). */
export async function markCrmLetterPrintedAction(letterId: string, leadId: string): Promise<CrmResult> {
  await requireSuperAdmin()
  if (!z.uuid().safeParse(letterId).success) return { ok: false, error: 'invalid' }
  const admin = createAdminClient()
  const { data: letter } = await admin
    .from('crm_letters')
    .select('printed_at, print_count')
    .eq('id', letterId)
    .eq('lead_id', leadId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!letter) return { ok: false, error: 'not_found' }
  const { error } = await admin
    .from('crm_letters')
    .update({ printed_at: letter.printed_at ?? new Date().toISOString(), print_count: letter.print_count + 1 })
    .eq('id', letterId)
  if (error) return { ok: false, error: 'save_failed' }
  refresh(leadId)
  return { ok: true }
}

/**
 * "Mailed": the letter went in the mail. Once per letter: stamps it and logs
 * a Mailer on the timeline (its words kept there), which moves a New lead to
 * Contacted like any first contact.
 */
export async function markCrmLetterMailedAction(letterId: string, leadId: string): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(letterId).success || !z.uuid().safeParse(leadId).success) return { ok: false, error: 'invalid' }
  const admin = createAdminClient()
  const now = new Date().toISOString()
  // Claim it: only one press logs the Mailer.
  const { data: claimed, error } = await admin
    .from('crm_letters')
    .update({ mailed_at: now })
    .eq('id', letterId)
    .eq('lead_id', leadId)
    .is('deleted_at', null)
    .is('mailed_at', null)
    .not('printed_at', 'is', null)
    .select('title, body')
  if (error) return { ok: false, error: 'save_failed' }
  if (!claimed?.length) return { ok: false, error: 'not_found' }

  const { data: lead } = await admin.from('crm_leads').select('stage').eq('id', leadId).is('deleted_at', null).maybeSingle()
  const { error: actErr } = await admin.from('crm_activities').insert({
    lead_id: leadId,
    kind: 'mailer',
    direction: 'outbound',
    outcome: 'sent',
    subject: claimed[0].title.slice(0, 200),
    body: claimed[0].body,
    occurred_at: now,
    created_by: userId,
  })
  if (actErr) console.error('[crm.letters] mailer activity failed', actErr.message)
  if (lead?.stage === 'new') {
    await moveStage(admin, leadId, 'new', { stage: 'contacted', won_at: null, won_amount: null, lost_reason: null }, userId)
  }
  refresh(leadId)
  return { ok: true }
}

/** Remove a letter from the lead (kept with deleted_at; a mailed one stays on the timeline). */
export async function removeCrmLetterAction(letterId: string, leadId: string): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(letterId).success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('crm_letters')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId })
    .eq('id', letterId)
    .eq('lead_id', leadId)
  if (error) return { ok: false, error: 'save_failed' }
  refresh(leadId)
  return { ok: true }
}

const templateSchema = z.object({
  id: z.uuid().nullish().transform((v) => v ?? null),
  name: z.string().trim().min(1).max(LETTER_TITLE_MAX),
  kind: z.enum(LETTER_KINDS),
  language: z.enum(LETTER_LANGUAGES),
  body: z.string(),
})
export type CrmLetterTemplateInput = z.input<typeof templateSchema>
export type CrmTemplateResult = { ok: true; id: string } | { ok: false; error: 'invalid' | 'unknown_variable' | 'save_failed'; names?: string[] }

/** Add or change a reusable letter. A `{{name}}` that is not a variable is refused (it would print as typed). */
export async function saveCrmLetterTemplateAction(input: CrmLetterTemplateInput): Promise<CrmTemplateResult> {
  const { userId } = await requireSuperAdmin()
  const v = templateSchema.safeParse(input)
  if (!v.success) return { ok: false, error: 'invalid' }
  const body = cleanLetterBody(v.data.body)
  if (!body) return { ok: false, error: 'invalid' }
  const unknown = unknownVariables(body)
  if (unknown.length > 0) return { ok: false, error: 'unknown_variable', names: unknown }

  const admin = createAdminClient()
  const row = { name: v.data.name, kind: v.data.kind, language: v.data.language, body, updated_by: userId, updated_at: new Date().toISOString() }
  if (v.data.id) {
    const { data, error } = await admin.from('crm_letter_templates').update(row).eq('id', v.data.id).is('deleted_at', null).select('id')
    if (error || !data?.length) return { ok: false, error: 'save_failed' }
    revalidatePath(PATH, 'layout')
    return { ok: true, id: v.data.id }
  }
  const { data, error } = await admin.from('crm_letter_templates').insert({ ...row, created_by: userId }).select('id').single()
  if (error || !data) return { ok: false, error: 'save_failed' }
  revalidatePath(PATH, 'layout')
  return { ok: true, id: data.id }
}

export async function removeCrmLetterTemplateAction(id: string): Promise<CrmResult> {
  const { userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient()
    .from('crm_letter_templates')
    .update({ deleted_at: new Date().toISOString(), updated_by: userId })
    .eq('id', id)
  if (error) return { ok: false, error: 'save_failed' }
  revalidatePath(PATH, 'layout')
  return { ok: true }
}
