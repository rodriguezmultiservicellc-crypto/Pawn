'use server'

import { revalidatePath } from 'next/cache'
import { logAudit } from '@/lib/audit'
import { clientelingScope, isUuid } from '@/lib/clienteling/followup-writes'
import { EXAMPLE_SNIPPETS, cleanSnippet, type SnippetError } from '@/lib/clienteling/messages'
import {
  RULE_KEYS,
  cleanRuleSettings,
  isRuleKey,
  type RuleInput,
  type RuleKey,
  type RuleSetting,
  type RuleSettingsError,
} from '@/lib/clienteling/auto-followups'
import { loadRuleSettings } from '@/lib/clienteling/auto-followups-server'

/**
 * Settings → Sales CRM: the store's automatic follow-ups (patches/0251) and
 * ready-made messages (patches/0245;
 * CLAUDE.md rule 68). Both 'clienteling.use' and 'clienteling.manage', and
 * the store's switch. clienteling_snippets has RLS on and NO policy: written
 * with the service role only after `manageScope` answered ok, every statement
 * filtered to the store. Never hard-deleted: Remove is a soft delete.
 */

type SnippetActionError = 'off' | 'not_allowed' | 'not_found' | 'failed'
type Result<E extends string = never> = { ok: true } | { ok: false; error: SnippetActionError | E }

async function manageScope() {
  const s = await clientelingScope()
  if (!s.ok) return s
  if (!s.canManage) return { ok: false as const, error: 'not_allowed' as const }
  return s
}

function refresh() {
  revalidatePath('/settings/clienteling')
  revalidatePath('/settings')
}

/** `id: null` adds one; an id changes that one. */
export async function saveSnippetAction(input: {
  id: string | null
  title: string
  body_en: string
  body_es: string
  is_active: boolean
}): Promise<Result<SnippetError>> {
  const s = await manageScope()
  if (!s.ok) return s
  // What the browser sent is checked again here: lengths, and no {{…}} the program does not know.
  const clean = cleanSnippet(input)
  if (!clean.ok) return clean
  const is_active = input.is_active === true

  if (input.id === null) {
    const { data, error } = await s.admin
      .from('clienteling_snippets')
      .insert({ tenant_id: s.tenantId, ...clean.value, is_active, created_by: s.userId, updated_by: s.userId })
      .select('id')
      .single()
    if (error || !data) {
      console.error('[clienteling] add ready-made message', error?.message)
      return { ok: false, error: 'failed' }
    }
    await logAudit({
      tenantId: s.tenantId,
      userId: s.userId,
      action: 'create',
      tableName: 'clienteling_snippets',
      recordId: data.id,
      changes: { ...clean.value, is_active },
    })
    refresh()
    return { ok: true }
  }

  if (!isUuid(input.id)) return { ok: false, error: 'not_found' }
  const { data, error } = await s.admin
    .from('clienteling_snippets')
    .update({ ...clean.value, is_active, updated_by: s.userId })
    .eq('id', input.id)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[clienteling] change ready-made message', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'clienteling_snippets',
    recordId: input.id,
    changes: { ...clean.value, is_active },
  })
  refresh()
  return { ok: true }
}

export async function removeSnippetAction(input: { id: string }): Promise<Result> {
  const s = await manageScope()
  if (!s.ok) return s
  if (!isUuid(input.id)) return { ok: false, error: 'not_found' }
  const { data, error } = await s.admin
    .from('clienteling_snippets')
    .update({ deleted_at: new Date().toISOString(), deleted_by: s.userId })
    .eq('id', input.id)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[clienteling] remove ready-made message', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'soft_delete',
    tableName: 'clienteling_snippets',
    recordId: input.id,
  })
  refresh()
  return { ok: true }
}

/** The four examples, for a store that has NO ready-made message yet. A store that has any: nothing happens. */
export async function addExampleSnippetsAction(): Promise<Result> {
  const s = await manageScope()
  if (!s.ok) return s
  const { count, error: cErr } = await s.admin
    .from('clienteling_snippets')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
  if (cErr || count === null) return { ok: false, error: 'failed' }
  if (count > 0) return { ok: true }
  const { error } = await s.admin
    .from('clienteling_snippets')
    .insert(EXAMPLE_SNIPPETS.map((x) => ({ tenant_id: s.tenantId, ...x, created_by: s.userId, updated_by: s.userId })))
  if (error) {
    console.error('[clienteling] example ready-made messages', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'clienteling_snippets',
    recordId: s.tenantId,
    changes: { examples: EXAMPLE_SNIPPETS.map((x) => x.title) },
  })
  refresh()
  return { ok: true }
}

/**
 * The automatic follow-ups (patches/0251): every rule's On, days and (the
 * thank-you's) minimum, all seven at once. Checked again here with
 * cleanRuleSettings — the same rule the screen uses. clienteling_rules has
 * RLS on and NO policy: written with the service role after manageScope.
 */
export async function saveFollowupRulesAction(
  input: ReadonlyArray<RuleInput>,
): Promise<{ ok: true } | { ok: false; error: SnippetActionError | RuleSettingsError; rule?: RuleKey }> {
  const s = await manageScope()
  if (!s.ok) return s
  // All seven, each once (cleanRuleSettings refuses a repeat or an unknown key).
  if (!Array.isArray(input) || input.length !== RULE_KEYS.length) return { ok: false, error: 'bad_rule' }
  // A rule that is off keeps its saved days / minimum when what was sent for it is not valid.
  let stored: Record<RuleKey, RuleSetting>
  try {
    stored = await loadRuleSettings(s.tenantId)
  } catch (e) {
    console.error('[clienteling] automatic follow-ups not read', e instanceof Error ? e.message : String(e))
    return { ok: false, error: 'failed' }
  }
  const clean = cleanRuleSettings(input, stored)
  // The refusal names its line, so the screen can say which one.
  if (!clean.ok) return { ok: false, error: clean.error, ...(isRuleKey(clean.rule) ? { rule: clean.rule } : {}) }
  const now = new Date().toISOString()
  const { error } = await s.admin
    .from('clienteling_rules')
    .upsert(
      clean.value.map((r) => ({ tenant_id: s.tenantId, ...r, updated_by: s.userId, updated_at: now })),
      { onConflict: 'tenant_id,rule_key' },
    )
  if (error) {
    console.error('[clienteling] automatic follow-ups not saved', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'clienteling_rules',
    recordId: s.tenantId,
    changes: { rules: clean.value },
  })
  refresh()
  return { ok: true }
}

/**
 * The day-before reminder of Sales CRM appointments (patches/0327): on / off
 * for the store. `settings` is written with the service role after both
 * Sales CRM keys (managers cannot write settings through RLS, rule 53).
 */
export async function setAppointmentRemindersAction(input: { on: boolean }): Promise<Result> {
  const s = await manageScope()
  if (!s.ok) return s
  const on = input.on === true
  const { data, error } = await s.admin
    .from('settings')
    .update({ appointment_reminders: on })
    .eq('tenant_id', s.tenantId)
    .select('tenant_id')
  if (error || !data || data.length === 0) return { ok: false, error: 'failed' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'settings',
    recordId: s.tenantId,
    changes: { appointment_reminders: on },
  })
  refresh()
  revalidatePath('/clienteling/calendar')
  return { ok: true }
}
