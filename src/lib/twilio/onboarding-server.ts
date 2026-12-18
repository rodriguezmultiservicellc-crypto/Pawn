import 'server-only'

/**
 * "Set up texting" — the database side and the real Twilio calls
 * (patches/0301). Called ONLY after requireSuperAdmin() (the admin actions)
 * or the cron secret (the daily review job).
 *
 * One step per call (`runNextStep`), each result saved before the next.
 * Credentials:
 *  - 'main'      Sol's Main API key on RMS's account (platform.ts) — creating
 *                the subaccount ("To create, update, or list subaccounts, use
 *                a Main API key", https://www.twilio.com/docs/iam/api/account),
 *                reading a number of the main account and moving it ("You must
 *                use your main account's credentials",
 *                https://www.twilio.com/docs/iam/api/subaccounts).
 *  - 'sub_token' the subaccount's own SID + auth token (Vault), only to make
 *                the subaccount's API key.
 *  - 'sub_key'   that Standard API key (Vault) for everything else: "Main
 *                account API Keys are only available to access main account
 *                resources", and subdomain APIs (TrustHub, Messaging) "must be
 *                accessed directly using subaccount credentials"
 *                (https://www.twilio.com/docs/iam/api/subaccounts).
 * RMS's auth token is never used. A call is refused unless `callAllowed`
 * says it targets the main account or THE subaccount recorded on this row.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret, setTenantSecret } from '@/lib/secrets/vault'
import { logAudit } from '@/lib/audit'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { sendOperatorEmail } from '@/lib/email/platform'
import { appBaseUrl } from '@/lib/store/orders'
import { escapeHtml } from '@/lib/html/escape'
import { platformTwilio, platformTwilioTokenAuth } from '@/lib/twilio/platform'
import type { TextingDatabase, TextingSetupPatch, TextingSetupRow } from '@/types/texting-setups'
import {
  GATE_STEPS,
  STEP_GROUPS,
  adoptableProfile,
  canAdoptProfile,
  fetchCustomerProfileCall,
  fetchServiceNumberCall,
  findNumberCall,
  twilioErrorText,
  stepsAfterAdopt,
  type AdoptRefusal,
  groupState,
  TRUSTHUB,
  attachmentKey,
  attachments,
  callAllowed,
  einLast4,
  nextStep,
  parseReview,
  prefillSamples,
  reviewFromJson,
  toE164,
  type NumberLookup,
  type StepKey,
  type TextingReview,
  type TwilioCall,
} from './onboarding'
import { StepFail, executeMarketingStep, executeStep, lookupMainNumber, type HttpResult, type TwilioHttp } from './onboarding-run'
import {
  MARKETING_GATE,
  defaultMarketingReview,
  deleteMarketingCampaignCall,
  nextMarketingStep,
  notMarketingWord,
  parseMarketingReview,
  type MarketingReview,
  type MarketingStep,
} from './marketing'
import type { Json } from '@/types/database'
import { inboundWebhookUrl } from './inbound-config'

const TIMEOUT_MS = 20_000
const LEASE_MS = 90_000

function db(): SupabaseClient<TextingDatabase> {
  return createAdminClient() as unknown as SupabaseClient<TextingDatabase>
}

/** Sol's primary (ISV) customer profile on RMS's main account — made in Twilio's Console only. */
function primaryProfileSid(): string | null {
  const v = process.env.TWILIO_PRIMARY_PROFILE_SID?.trim()
  return v && /^BU[0-9a-f]{32}$/.test(v) ? v : null
}

// ── HTTP ─────────────────────────────────────────────────────────────────

async function send(call: TwilioCall, authorization: string): Promise<HttpResult> {
  try {
    const res = await fetch(call.url, {
      method: call.method,
      headers: {
        Authorization: authorization,
        ...(call.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: call.form ? call.form.toString() : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'manual',
      cache: 'no-store',
    })
    const text = await res.text()
    let body: unknown = null
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      body = { message: text.slice(0, 200) }
    }
    return { status: res.status, body }
  } catch (e) {
    return { status: 0, body: { message: e instanceof Error ? e.message.slice(0, 200) : 'no answer' } }
  }
}

function basic(user: string, secret: string): string {
  return `Basic ${Buffer.from(`${user}:${secret}`).toString('base64')}`
}

/**
 * The HTTP function for one setup. Credentials are resolved per call from
 * Vault; the subaccount is ALWAYS the one recorded on the row (re-read by the
 * caller just before), never one from a request.
 */
function httpFor(tenantId: string, getRow: () => TextingSetupRow): TwilioHttp {
  return async (call) => {
    const main = platformTwilio()
    if (!main) return { status: 0, body: { message: 'Sol\'s Twilio key is not set up' } }
    const row = getRow()
    if (!callAllowed(call, main.accountSid, row.subaccount_sid)) {
      return { status: 0, body: { message: 'refused: the call does not target this store\'s own subaccount' } }
    }
    if (call.auth === 'main') return send(call, main.authorization)
    if (call.auth === 'main_token') {
      const token = platformTwilioTokenAuth()
      if (!token) return { status: 0, body: { message: 'TWILIO_AUTH_TOKEN_SECONDARY is not set on Vercel' } }
      return send(call, token)
    }
    const sub = row.subaccount_sid as string
    if (call.auth === 'sub_token') {
      const t = await readTenantSecret(tenantId, 'twilio_isv_auth_token')
      if (!t.ok || !t.value) return { status: 0, body: { message: 'the subaccount\'s auth token could not be read' } }
      return send(call, basic(sub, t.value))
    }
    const k = await readTenantSecret(tenantId, 'twilio_isv_api_key_secret')
    if (!row.api_key_sid || !k.ok || !k.value) return { status: 0, body: { message: 'the subaccount\'s API key could not be read' } }
    return send(call, basic(row.api_key_sid, k.value))
  }
}

/** Main-account-only HTTP (no setup row): read-only lookups. */
function mainHttp(): TwilioHttp | null {
  const main = platformTwilio()
  if (!main) return null
  return async (call) => {
    if (call.auth !== 'main' || call.method !== 'GET' || !callAllowed(call, main.accountSid, null)) {
      return { status: 0, body: { message: 'refused' } }
    }
    return send(call, main.authorization)
  }
}

// ── Reads ────────────────────────────────────────────────────────────────

export async function loadSetupRow(tenantId: string): Promise<{ ok: true; row: TextingSetupRow | null } | { ok: false }> {
  const { data, error } = await db().from('texting_setups').select('*').eq('tenant_id', tenantId).maybeSingle()
  if (error) {
    console.error('[texting] load', error.message)
    return { ok: false }
  }
  return { ok: true, row: (data as TextingSetupRow | null) ?? null }
}

export type PrimaryProfileState =
  | { state: 'not_set_up' }
  | { state: 'missing' }
  | { state: 'ok'; status: string; approved: boolean }
  | { state: 'error'; detail: string }

/**
 * READ-ONLY: Sol's primary customer profile and its status.
 * https://www.twilio.com/docs/trust-hub/trusthub-rest-api/customer-profiles (fetch)
 * The ISV guide: it must be "Twilio Approved" before secondaries.
 */
export async function primaryProfileState(): Promise<PrimaryProfileState> {
  const http = mainHttp()
  if (!http) return { state: 'not_set_up' }
  const sid = primaryProfileSid()
  if (!sid) return { state: 'missing' }
  const res = await http({ method: 'GET', url: `${TRUSTHUB}/CustomerProfiles/${sid}`, auth: 'main' })
  if (res.status < 200 || res.status >= 300) {
    const m = (res.body as { message?: unknown } | null)?.message
    return { state: 'error', detail: `${res.status || 'no answer'}${typeof m === 'string' ? `: ${m.slice(0, 120)}` : ''}` }
  }
  const status = String((res.body as { status?: unknown }).status ?? '')
  return { state: 'ok', status, approved: status === 'twilio-approved' }
}

export type NumberLookupResult =
  | { ok: true; lookup: NumberLookup; attachments: string[]; key: string }
  | { ok: false; error: 'not_set_up' | 'phone' | 'failed'; detail?: string }

/** READ-ONLY: an existing number of the main account and what it serves now. */
export async function lookupExistingNumber(rawPhone: string): Promise<NumberLookupResult> {
  const phone = toE164(rawPhone)
  if (!/^\+1[2-9][0-9]{9}$/.test(phone)) return { ok: false, error: 'phone' }
  const http = mainHttp()
  const main = platformTwilio()
  if (!http || !main) return { ok: false, error: 'not_set_up' }
  try {
    const lookup = await lookupMainNumber(phone, http, main.accountSid)
    return { ok: true, lookup, attachments: attachments(lookup), key: attachmentKey(lookup) }
  } catch (e) {
    return { ok: false, error: 'failed', detail: e instanceof StepFail ? e.message : undefined }
  }
}

export type TextingPrefill = {
  storeName: string
  legalName: string
  ein: string
  businessType: string
  street: string
  street2: string
  city: string
  state: string
  zip: string
  website: string
  storePhone: string
  notifyEmail: string
  areaCode: string
  samples: string[]
}

/** The review form's starting values: the store's own rows. The representative is never filled. */
export async function loadPrefill(tenantId: string): Promise<TextingPrefill | null> {
  const admin = createAdminClient()
  const [{ data: t }, { data: bp }, { data: tpl }, contact] = await Promise.all([
    admin.from('tenants').select('name, dba, phone, address, city, state, zip').eq('id', tenantId).maybeSingle(),
    admin
      .from('tenant_business_profile')
      .select('legal_name, ein, entity_type, website, physical_address1, physical_address2, physical_city, physical_state, physical_zip')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    admin
      .from('message_templates')
      .select('kind, body')
      .eq('tenant_id', tenantId)
      .eq('channel', 'sms')
      .eq('language', 'en')
      .eq('is_enabled', true)
      .is('deleted_at', null)
      .order('kind')
      .limit(20),
    getPlatformContact().catch(() => null),
  ])
  if (!t) return null
  const storeName = t.dba?.trim() || t.name
  const storePhone = t.phone?.trim() ?? ''
  const digits = storePhone.replace(/\D/g, '')
  const entity = bp?.entity_type
  return {
    storeName,
    legalName: bp?.legal_name?.trim() || t.name,
    ein: bp?.ein?.trim() ?? '',
    businessType: entity === 'llc' ? 'Limited Liability Corporation' : entity === 'corporation' ? 'Corporation' : entity === 'partnership' ? 'Partnership' : '',
    street: bp?.physical_address1?.trim() || t.address?.trim() || '',
    street2: bp?.physical_address2?.trim() ?? '',
    city: bp?.physical_city?.trim() || t.city?.trim() || '',
    state: (bp?.physical_state?.trim() || t.state?.trim() || '').toUpperCase(),
    zip: bp?.physical_zip?.trim() || t.zip?.trim() || '',
    website: bp?.website?.trim() ?? '',
    storePhone,
    notifyEmail: contact?.email?.trim() ?? '',
    areaCode: digits.length >= 10 ? digits.slice(-10, -7) : '',
    samples: prefillSamples(
      (tpl ?? []).map((x) => x.body),
      { shopName: storeName, shopPhone: storePhone },
    ),
  }
}

// ── Writes ───────────────────────────────────────────────────────────────

export type SetupError =
  | 'failed'
  | 'invalid'
  | 'locked'
  | 'not_set_up'
  | 'primary_not_approved'
  | 'number_ack'
  | 'number_not_found'
  | 'number_lookup_failed'
  | 'busy'
  | 'not_running'
  | 'too_late'

/** The draft as typed: only the form's own keys, only text / arrays of text, bounded. */
function cleanDraft(input: unknown): Record<string, unknown> {
  const pick = (v: unknown): unknown => {
    if (typeof v === 'string') return v.slice(0, 4096)
    if (typeof v === 'boolean') return v
    if (Array.isArray(v)) return v.slice(0, 5).map((x) => (typeof x === 'string' ? x.slice(0, 1024) : ''))
    if (v && typeof v === 'object') {
      const o: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 12)) if (/^[a-zA-Z0-9]{1,30}$/.test(k)) o[k] = pick(x)
      return o
    }
    return ''
  }
  const out = pick(input)
  return out && typeof out === 'object' && !Array.isArray(out) ? (out as Record<string, unknown>) : {}
}

/** Save the review as a draft (draft / cancelled only — a submitted review is frozen). */
export async function saveDraft(tenantId: string, userId: string, input: unknown): Promise<{ ok: true } | { ok: false; error: SetupError }> {
  const loaded = await loadSetupRow(tenantId)
  if (!loaded.ok) return { ok: false, error: 'failed' }
  const row = loaded.row
  if (row && row.submitted_at) return { ok: false, error: 'locked' }
  const draft = cleanDraft(input)
  const mode = (draft.number as { mode?: unknown } | undefined)?.mode
  const numberMode = mode === 'buy' || mode === 'existing' ? mode : null
  const res = row
    ? await db().from('texting_setups').update({ review: draft, number_mode: numberMode, status: 'draft', updated_by: userId }).eq('id', row.id)
    : await db().from('texting_setups').insert({ tenant_id: tenantId, review: draft, number_mode: numberMode, status: 'draft', created_by: userId, updated_by: userId })
  if (res.error) {
    console.error('[texting] save draft', res.error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: row?.status === 'cancelled' ? 'texting_setup_reopen' : 'texting_setup_save',
    tableName: 'texting_setups',
    recordId: row?.id ?? tenantId,
    changes: { draft: true, number_mode: numberMode },
  })
  return { ok: true }
}

/**
 * Submit: the review checked, Sol's Twilio key + approved primary profile
 * present, an existing number looked up AGAIN and its attachment
 * acknowledged; then frozen and the setup set running. Nothing is sent to
 * Twilio here — the steps run one per runNextStep call.
 */
export async function submitSetup(
  tenantId: string,
  userId: string,
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: SetupError; errors?: Record<string, string> }> {
  const parsed = parseReview(input)
  if (!parsed.ok) return { ok: false, error: 'invalid', errors: parsed.errors }
  const review = parsed.review
  const loaded = await loadSetupRow(tenantId)
  if (!loaded.ok) return { ok: false, error: 'failed' }
  const row = loaded.row
  if (row && row.submitted_at) return { ok: false, error: 'locked' }
  if (!platformTwilio()) return { ok: false, error: 'not_set_up' }
  const primary = await primaryProfileState()
  if (primary.state !== 'ok' || !primary.approved) return { ok: false, error: 'primary_not_approved' }

  if (review.number.mode === 'existing') {
    const l = await lookupExistingNumber(review.number.phone)
    if (!l.ok) return { ok: false, error: l.error === 'phone' ? 'invalid' : 'number_lookup_failed', errors: l.error === 'phone' ? { 'number.phone': 'phone' } : undefined }
    if (!l.lookup.found) return { ok: false, error: 'number_not_found', errors: { 'number.phone': 'not_found' } }
    if (l.key !== review.number.ackKey) return { ok: false, error: 'number_ack', errors: { 'number.ack': 'required' } }
  }

  const now = new Date().toISOString()
  const patch = {
    review: review as unknown,
    number_mode: review.number.mode,
    status: 'running' as const,
    submitted_at: now,
    submitted_by: userId,
    last_error: null,
    last_error_at: null,
    updated_by: userId,
  }
  const res = row
    ? await db().from('texting_setups').update(patch).eq('id', row.id).is('submitted_at', null)
    : await db().from('texting_setups').insert({ ...patch, tenant_id: tenantId, created_by: userId })
  if (res.error) {
    console.error('[texting] submit', res.error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'texting_setup_submit',
    tableName: 'texting_setups',
    recordId: row?.id ?? tenantId,
    changes: {
      legal_name: review.legalName,
      ein_last4: einLast4(review.ein),
      business_type: review.businessType,
      use_case: review.useCase,
      number_mode: review.number.mode,
      number: review.number.mode === 'existing' ? review.number.phone : `area ${review.number.areaCode}`,
      number_acknowledged: review.number.mode === 'existing' ? review.number.ackKey || null : null,
    },
  })
  return { ok: true }
}

/** Cancel — only while nothing exists at Twilio (no subaccount yet). */
export async function cancelSetup(tenantId: string, userId: string): Promise<{ ok: true } | { ok: false; error: SetupError }> {
  const loaded = await loadSetupRow(tenantId)
  if (!loaded.ok || !loaded.row) return { ok: false, error: 'failed' }
  const row = loaded.row
  if (row.subaccount_sid || row.steps_done.length > 0) return { ok: false, error: 'too_late' }
  if (row.lease_until && Date.parse(row.lease_until) > Date.now()) return { ok: false, error: 'busy' }
  const { data, error } = await db()
    .from('texting_setups')
    .update({ status: 'cancelled', submitted_at: null, submitted_by: null, updated_by: userId })
    .eq('id', row.id)
    .is('subaccount_sid', null)
    .select('id')
  if (error || !data?.length) return { ok: false, error: error ? 'failed' : 'too_late' }
  await logAudit({ tenantId, userId, action: 'texting_setup_cancel', tableName: 'texting_setups', recordId: row.id, changes: { from: row.status } })
  return { ok: true }
}

export type RunResult = {
  ok: boolean
  step: StepKey | null
  status: TextingSetupRow['status'] | null
  error: string | null
  /** True when the caller may run the next step at once. */
  more: boolean
}

/**
 * Run the NEXT step (one Twilio step) and save what happened. Never throws.
 * The Continue button and the hourly job (`advanceSetup`) both use it.
 */
export async function runNextStep(tenantId: string, userId: string | null): Promise<RunResult> {
  const fail = (error: string, row?: TextingSetupRow | null): RunResult => ({ ok: false, step: null, status: row?.status ?? null, error, more: false })
  try {
    const loaded = await loadSetupRow(tenantId)
    if (!loaded.ok) return fail('failed')
    let row = loaded.row
    if (!row || !row.submitted_at || !['running', 'failed', 'waiting_review'].includes(row.status)) return fail('not_running', row)
    const review = reviewFromJson(row.review)
    if (!review) return fail('invalid', row)
    const step = nextStep({ steps_done: row.steps_done, review })
    if (!step) {
      await db().from('texting_setups').update({ status: 'approved', lease_until: null }).eq('id', row.id)
      return { ok: true, step: null, status: 'approved', error: null, more: false }
    }

    // Claim the step: nobody else runs this setup for the next 90 s.
    const now = new Date()
    const { data: claimed, error: claimErr } = await db()
      .from('texting_setups')
      .update({ lease_until: new Date(now.getTime() + LEASE_MS).toISOString(), current_step: step })
      .eq('id', row.id)
      .eq('updated_at', row.updated_at)
      .or(`lease_until.is.null,lease_until.lt."${now.toISOString()}"`)
      .select('*')
    if (claimErr) return fail('failed', row)
    if (!claimed?.length) return fail('busy', row)
    row = claimed[0] as TextingSetupRow
    const setupId = row.id

    const main = platformTwilio()
    if (!main) {
      await db().from('texting_setups').update({ lease_until: null, status: 'failed', last_error: 'Sol\'s Twilio key is not set up', last_error_at: now.toISOString() }).eq('id', setupId)
      return fail('not_set_up', row)
    }

    let current = row
    const outcome = await executeStep(step, current, review, {
      http: httpFor(tenantId, () => current),
      mainSid: main.accountSid,
      primaryProfileSid: primaryProfileSid(),
      save: async (patch: TextingSetupPatch) => {
        const { data, error } = await db().from('texting_setups').update(patch).eq('id', setupId).select('*')
        if (error || !data?.length) throw new Error(`could not save ${Object.keys(patch).join(', ')}: ${error?.message ?? 'no row'}`)
        current = data[0] as TextingSetupRow
      },
      saveSecret: async (kind, value) => {
        const r = await setTenantSecret(tenantId, kind === 'auth_token' ? 'twilio_isv_auth_token' : 'twilio_isv_api_key_secret', value)
        if (!r.ok) throw new Error('could not save the secret in Vault')
      },
    })

    const stamp = new Date().toISOString()
    let patch: TextingSetupPatch
    if (outcome.kind === 'done') {
      const stepsDone = [...current.steps_done, step]
      const after = nextStep({ steps_done: stepsDone, review })
      patch = { steps_done: stepsDone, status: after ? 'running' : 'approved', current_step: after, last_error: null, last_error_at: null, lease_until: null }
    } else if (outcome.kind === 'wait') {
      patch = { status: 'waiting_review', lease_until: null, last_error: null }
    } else if (outcome.kind === 'unreadable') {
      // The review could not be read: the setup stays as it was; noted, tried again later.
      patch = { status: current.status === 'running' ? 'waiting_review' : current.status, last_error: outcome.error.slice(0, 1000), last_error_at: stamp, lease_until: null }
    } else {
      patch = { status: 'failed', last_error: outcome.error.slice(0, 1000), last_error_at: stamp, lease_until: null }
    }
    if (userId) patch.updated_by = userId
    const { error: endErr } = await db().from('texting_setups').update(patch).eq('id', setupId)
    if (endErr) console.error('[texting] step end', step, endErr.message)

    // A review gate that is still waiting is not an event worth a row every day.
    if (!((outcome.kind === 'wait' || outcome.kind === 'unreadable') && current.status === 'waiting_review')) {
      await logAudit({
        tenantId,
        userId,
        action: GATE_STEPS.has(step) ? 'texting_setup_review' : 'texting_setup_step',
        tableName: 'texting_setups',
        recordId: setupId,
        changes: {
          step,
          outcome: outcome.kind,
          error: outcome.kind === 'failed' || outcome.kind === 'unreadable' ? outcome.error.slice(0, 300) : null,
          brand_status: current.brand_status,
          campaign_status: current.campaign_status,
        },
      })
    }
    const status = patch.status ?? current.status
    return {
      ok: outcome.kind !== 'failed' && outcome.kind !== 'unreadable',
      step,
      status,
      error: outcome.kind === 'failed' || outcome.kind === 'unreadable' ? outcome.error : null,
      // Only straight steps carry on by themselves; a gate that passes
      // (brand approved) waits for a person to press Continue.
      more: outcome.kind === 'done' && status === 'running' && !GATE_STEPS.has(step),
    }
  } catch (e) {
    console.error('[texting] run', e instanceof Error ? e.message : e)
    return fail('failed')
  }
}

export type AdoptResult = { ok: true; status: string } | { ok: false; error: AdoptRefusal | 'failed' }

/**
 * Use a business (secondary customer) profile made BY HAND in the store's
 * subaccount, when Twilio refused to make it through the API. Read with the
 * subaccount's OWN key (so it can only be that subaccount's), checked
 * (secondary policy, submitted), then its SID is saved (write-once) and the
 * profile steps marked done. Never on a setup whose API flow already made one.
 * Call after requireSuperAdmin.
 */
export async function adoptExistingProfile(tenantId: string, userId: string, rawSid: string): Promise<AdoptResult> {
  const sid = rawSid.trim()
  if (!/^BU[0-9a-f]{32}$/.test(sid)) return { ok: false, error: 'bad_sid' }
  try {
    const loaded = await loadSetupRow(tenantId)
    if (!loaded.ok || !loaded.row) return { ok: false, error: 'failed' }
    const row = loaded.row
    const review = reviewFromJson(row.review)
    if (!row.subaccount_sid || !row.api_key_sid || !canAdoptProfile({ steps_done: row.steps_done, review, customer_profile_sid: row.customer_profile_sid })) {
      return { ok: false, error: 'not_now' }
    }
    if (!platformTwilio()) return { ok: false, error: 'failed' }
    const res = await httpFor(tenantId, () => row)(fetchCustomerProfileCall(sid))
    if (res.status === 404) return { ok: false, error: 'not_found' }
    if (res.status < 200 || res.status >= 300) return { ok: false, error: 'failed' }
    const check = adoptableProfile(sid, res.body)
    if (!check.ok) return check
    const stepsDone = stepsAfterAdopt(row.steps_done)
    const after = nextStep({ steps_done: stepsDone, review })
    const { error } = await db()
      .from('texting_setups')
      .update({
        customer_profile_sid: sid,
        steps_done: stepsDone,
        status: 'running',
        current_step: after,
        last_error: null,
        last_error_at: null,
        updated_by: userId,
      })
      .eq('id', row.id)
      .eq('updated_at', row.updated_at)
      .is('customer_profile_sid', null)
    if (error) {
      console.error('[texting] adopt', error.message)
      return { ok: false, error: 'failed' }
    }
    await logAudit({
      tenantId,
      userId,
      action: 'texting_setup_step',
      tableName: 'texting_setups',
      recordId: row.id,
      changes: { step: 'customer_profile', outcome: 'adopted', profile_sid: sid, profile_status: check.status },
    })
    return { ok: true, status: check.status }
  } catch (e) {
    console.error('[texting] adopt', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}

/**
 * Carry ONE submitted setup as far as it can go now (Eddy, 2026-12-17: "there
 * has to be an easier way"): step after step until a review to wait for, a
 * stop, or the end. The superadmin's Submit already accepted what follows
 * (brand + campaign fees, moving the number), so a review that passes no
 * longer waits for a Continue. Steps run one per call, each claimed with the
 * lease, exactly as the Continue button runs them.
 */
export async function advanceSetup(tenantId: string): Promise<RunResult> {
  let last: RunResult = { ok: false, step: null, status: null, error: 'not_running', more: false }
  for (let i = 0; i < 40; i++) {
    last = await runNextStep(tenantId, null)
    if (!last.ok || last.status !== 'running' || !last.step) break
  }
  return last
}

/**
 * The hourly job: every submitted setup that is running or waiting on a
 * review is advanced. Sol's contact is emailed when a store STOPS (needs a
 * person) or is APPROVED (texting is ready) — once, on that change.
 */
export async function refreshWaitingSetups(): Promise<{ checked: number; approved: number; failed: number; errors: number }> {
  const { data, error } = await db()
    .from('texting_setups')
    .select('tenant_id, status')
    .in('status', ['waiting_review', 'running'])
    .not('submitted_at', 'is', null)
    .limit(500)
  if (error) throw new Error(`texting_setups read failed: ${error.message}`)
  const out = { checked: 0, approved: 0, failed: 0, errors: 0 }

  // The MARKETING registrations (text campaigns, patches/0310) the same way.
  const { data: mkt, error: mktErr } = await db()
    .from('texting_setups')
    .select('tenant_id')
    .in('marketing_status', ['waiting_review', 'running'])
    .not('marketing_submitted_at', 'is', null)
    .limit(500)
  if (mktErr) throw new Error(`texting_setups (marketing) read failed: ${mktErr.message}`)
  for (const r of mkt ?? []) {
    const res = await advanceMarketing(r.tenant_id)
    out.checked++
    if (res.status === 'failed') {
      out.failed++
      await tellOperator(r.tenant_id, 'failed', { ...res, error: `marketing registration: ${res.error ?? 'unknown error'}` })
    } else if (res.status === 'approved') {
      out.approved++
      await tellOperator(r.tenant_id, 'approved', res, true)
    } else if (!res.ok && res.error !== 'busy') {
      out.errors++
    }
  }

  for (const r of data ?? []) {
    const res = await advanceSetup(r.tenant_id)
    out.checked++
    if (res.status === 'failed') {
      out.failed++
      await tellOperator(r.tenant_id, 'failed', res)
    } else if (res.status === 'approved') {
      out.approved++
      await tellOperator(r.tenant_id, 'approved', res)
    } else if (!res.ok && res.error !== 'busy') {
      out.errors++
    }
  }
  return out
}

/** One email to Sol's contact (Admin > Contact) about a store's texting setup. Never throws. */
async function tellOperator(tenantId: string, what: 'failed' | 'approved', res: RunResult, marketing = false): Promise<void> {
  try {
    const [contact, tenant, setup] = await Promise.all([
      getPlatformContact(),
      createAdminClient().from('tenants').select('name, dba').eq('id', tenantId).maybeSingle(),
      loadSetupRow(tenantId),
    ])
    if (!contact.email) return
    const store = tenant.data?.dba?.trim() || tenant.data?.name || tenantId
    const link = `${appBaseUrl()}/admin/tenants/${tenantId}?tab=texting`
    const number = setup.ok ? ((marketing ? setup.row?.marketing_number : setup.row?.phone_number) ?? '') : ''
    const subject = marketing
      ? `Marketing texts are ready for ${store}${number ? ` (${number})` : ''}`
      : what === 'approved'
        ? `Texting is ready for ${store}${number ? ` (${number})` : ''}`
        : `Texting setup stopped for ${store} — needs you`
    const line = marketing
      ? `Carriers approved ${store}'s MARKETING campaign${number ? ` on ${number}` : ''}. The store can send text campaigns now.`
      : what === 'approved'
        ? `Carriers approved ${store}'s texting campaign${number ? ` on ${number}` : ''}. The registration is complete.`
        : `${store}'s texting setup stopped at "${res.step ?? '?'}": ${res.error ?? 'unknown error'}. Open the Texting tab to see what Twilio said.`
    await sendOperatorEmail({
      to: contact.email,
      subject,
      text: `${line}\n\n${link}`,
      html: `<p>${escapeHtml(line)}</p><p><a href="${escapeHtml(link)}">Open the Texting tab</a></p>`,
    })
  } catch (e) {
    console.error('[texting] operator email', e instanceof Error ? e.message : e)
  }
}

// ── Switch sending to the registered number (patches/0307) ───────────────

export type SwitchError =
  | 'no_setup'
  | 'already'
  | 'not_approved'
  | 'campaign'
  | 'incomplete'
  | 'no_settings'
  | 'inbox_on'
  | 'no_token'
  | 'number_not_in_subaccount'
  | 'number_not_in_service'
  | 'twilio_unreachable'
  | 'failed'

function switchErrorOf(message: string): SwitchError {
  const m = /texting_switch_([a-z_]+)/.exec(message)
  const code = m?.[1] ?? ''
  const known: SwitchError[] = ['no_setup', 'already', 'not_approved', 'campaign', 'incomplete', 'no_settings', 'inbox_on', 'no_token']
  return (known as string[]).includes(code) ? (code as SwitchError) : 'failed'
}

/**
 * The store sends from its OWN subaccount and registered number from now on.
 * 1. The database says it may (approved, campaign VERIFIED, not switched, two-way
 *    texting off, the subaccount's token on file) — nothing written.
 * 2. Twilio says the number is in the subaccount AND in its Messaging Service
 *    (read with the subaccount's own key) — a number that would not send is
 *    never switched to.
 * 3. texting_switch_sending(): token + settings + the setup's record, ONE
 *    transaction. Audited with what sending used before (never a token).
 * Caller: requireSuperAdmin().
 */
export async function switchSending(
  tenantId: string,
  userId: string,
): Promise<{ ok: true; number: string } | { ok: false; error: SwitchError; detail?: string }> {
  const admin = createAdminClient()
  const check = await admin.rpc('texting_switch_sending', { p_tenant: tenantId, p_user: userId, p_check_only: true })
  if (check.error) {
    const e = switchErrorOf(check.error.message)
    if (e === 'failed') console.error('[texting] switch check', check.error.message)
    return { ok: false, error: e }
  }
  const loaded = await loadSetupRow(tenantId)
  if (!loaded.ok || !loaded.row) return { ok: false, error: 'failed' }
  const row = loaded.row
  const sub = row.subaccount_sid as string
  const service = row.messaging_service_sid as string
  const phone = row.phone_number as string
  const http = httpFor(tenantId, () => row)

  const found = await http(findNumberCall(sub, 'sub_key', { phone }))
  if (found.status === 0 || found.status >= 500) return { ok: false, error: 'twilio_unreachable', detail: twilioErrorText(found.status, found.body) }
  const numbers = ((found.body as { incoming_phone_numbers?: Array<{ sid?: string; phone_number?: string }> } | null)?.incoming_phone_numbers ?? [])
  const pn = numbers.find((n) => n.phone_number === phone)?.sid
  if (found.status !== 200 || !pn) return { ok: false, error: 'number_not_in_subaccount' }

  const inService = await http(fetchServiceNumberCall(service, pn, 'sub_key'))
  if (inService.status === 0 || inService.status >= 500) return { ok: false, error: 'twilio_unreachable', detail: twilioErrorText(inService.status, inService.body) }
  if (inService.status !== 200) return { ok: false, error: 'number_not_in_service' }

  const res = await admin.rpc('texting_switch_sending', { p_tenant: tenantId, p_user: userId, p_check_only: false })
  if (res.error) {
    const e = switchErrorOf(res.error.message)
    if (e === 'failed') console.error('[texting] switch', res.error.message)
    return { ok: false, error: e }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'texting_switch_sending',
    tableName: 'settings',
    recordId: tenantId,
    changes: {
      previous: res.data as Record<string, unknown> | null,
      now: { account_sid: sub, messaging_service_sid: service, phone_number: phone },
    },
  })
  return { ok: true, number: phone }
}

// ── The MARKETING registration for text campaigns (patches/0310) ─────────

export type MarketingError = 'failed' | 'invalid' | 'not_ready' | 'locked' | 'not_set_up' | 'no_inbound_url'

/**
 * Submit the store's marketing registration: only on a setup that is approved
 * AND whose sending was switched to its own subaccount (the marketing service
 * lives there). The review is frozen; the steps then run one per call.
 */
export async function submitMarketing(
  tenantId: string,
  userId: string,
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: MarketingError; errors?: Record<string, string> }> {
  const loaded = await loadSetupRow(tenantId)
  if (!loaded.ok || !loaded.row) return { ok: false, error: 'failed' }
  const row = loaded.row
  const main = reviewFromJson(row.review)
  if (row.status !== 'approved' || !row.sending_switched_at || !main) return { ok: false, error: 'not_ready' }
  if (row.marketing_submitted_at) return { ok: false, error: 'locked' }
  if (!platformTwilio()) return { ok: false, error: 'not_set_up' }
  if (!inboundWebhookUrl(tenantId)) return { ok: false, error: 'no_inbound_url' }
  const parsed = parseMarketingReview(input, main.storeName)
  if (!parsed.ok) return { ok: false, error: 'invalid', errors: parsed.errors }
  const { error } = await db()
    .from('texting_setups')
    .update({
      marketing_review: parsed.review as unknown,
      marketing_submitted_at: new Date().toISOString(),
      marketing_submitted_by: userId,
      marketing_status: 'running',
      marketing_last_error: null,
      marketing_last_error_at: null,
      updated_by: userId,
    })
    .eq('id', row.id)
    .is('marketing_submitted_at', null)
  if (error) {
    console.error('[texting] marketing submit', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'texting_marketing_submit',
    tableName: 'texting_setups',
    recordId: row.id,
    changes: { area_code: parsed.review.areaCode, samples: parsed.review.samples.length },
  })
  return { ok: true }
}

/** The recorded marketing campaign was rejected by the carriers: it may be fixed and sent again. */
export function canResubmitMarketing(row: Pick<TextingSetupRow, 'marketing_status' | 'marketing_campaign_sid' | 'marketing_campaign_status' | 'marketing_service_sid'> | null): boolean {
  return (
    !!row &&
    row.marketing_status === 'failed' &&
    !!row.marketing_campaign_sid &&
    !!row.marketing_service_sid &&
    (row.marketing_campaign_status ?? '').toUpperCase() === 'FAILED'
  )
}

/**
 * Fix and send again a MARKETING campaign the carriers rejected (patches/0321).
 * Twilio has no "edit": the failed campaign is DELETED at Twilio first (a 404
 * = already gone), then texting_marketing_resubmit() keeps it in the failed
 * list, takes the new words and clears the campaign; the steps then make a new
 * one on the same Messaging Service (the number stays). `expectSid` = the
 * campaign the page showed (a stale page changes nothing).
 */
export async function resubmitMarketing(
  tenantId: string,
  userId: string,
  expectSid: string,
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: MarketingError | 'not_failed' | 'changed' | 'twilio'; errors?: Record<string, string>; detail?: string }> {
  const loaded = await loadSetupRow(tenantId)
  if (!loaded.ok || !loaded.row) return { ok: false, error: 'failed' }
  const row = loaded.row
  if (!canResubmitMarketing(row)) return { ok: false, error: 'not_failed' }
  if (row.marketing_campaign_sid !== expectSid) return { ok: false, error: 'changed' }
  const main = reviewFromJson(row.review)
  if (!main) return { ok: false, error: 'not_ready' }
  if (!platformTwilio()) return { ok: false, error: 'not_set_up' }
  const parsed = parseMarketingReview(input, main.storeName)
  if (!parsed.ok) return { ok: false, error: 'invalid', errors: parsed.errors }
  const failedSid = row.marketing_campaign_sid as string
  const del = await httpFor(tenantId, () => row)(deleteMarketingCampaignCall(row.marketing_service_sid as string, failedSid))
  if (!((del.status >= 200 && del.status < 300) || del.status === 404)) {
    return { ok: false, error: 'twilio', detail: twilioErrorText(del.status, del.body) }
  }
  const { data, error } = await createAdminClient().rpc('texting_marketing_resubmit', {
    p_setup: row.id,
    p_failed_sid: failedSid,
    p_review: parsed.review as unknown as Json,
    p_actor: userId,
  })
  if (error) {
    console.error('[texting] marketing resubmit', error.message)
    return { ok: false, error: 'failed' }
  }
  if (data !== true) return { ok: false, error: 'changed' }
  await logAudit({
    tenantId,
    userId,
    action: 'texting_marketing_resubmit',
    tableName: 'texting_setups',
    recordId: row.id,
    changes: { failed_campaign: failedSid, error: row.marketing_last_error, area_code: parsed.review.areaCode, samples: parsed.review.samples.length },
  })
  return { ok: true }
}

/** Run the NEXT marketing step and save what happened. Never throws. */
export async function runNextMarketingStep(tenantId: string, userId: string | null): Promise<RunResult> {
  const fail = (error: string): RunResult => ({ ok: false, step: null, status: null, error, more: false })
  try {
    const loaded = await loadSetupRow(tenantId)
    if (!loaded.ok) return fail('failed')
    let row = loaded.row
    if (!row || !row.marketing_submitted_at || !['running', 'failed', 'waiting_review'].includes(row.marketing_status)) return fail('not_running')
    const main = reviewFromJson(row.review)
    const parsed = main ? parseMarketingReview(row.marketing_review, main.storeName) : null
    if (!main || !parsed?.ok) return fail('invalid')
    const step = nextMarketingStep(row.marketing_steps_done)
    if (!step) {
      await db().from('texting_setups').update({ marketing_status: 'approved', marketing_lease_until: null }).eq('id', row.id)
      return { ok: true, step: null, status: 'approved', error: null, more: false }
    }
    const inboundUrl = inboundWebhookUrl(tenantId)
    const mainKey = platformTwilio()
    if (!inboundUrl || !mainKey) return fail('not_set_up')

    const now = new Date()
    const { data: claimed, error: claimErr } = await db()
      .from('texting_setups')
      .update({ marketing_lease_until: new Date(now.getTime() + LEASE_MS).toISOString() })
      .eq('id', row.id)
      .eq('updated_at', row.updated_at)
      .or(`marketing_lease_until.is.null,marketing_lease_until.lt."${now.toISOString()}"`)
      .select('*')
    if (claimErr) return fail('failed')
    if (!claimed?.length) return fail('busy')
    row = claimed[0] as TextingSetupRow
    const setupId = row.id

    let current = row
    const outcome = await executeMarketingStep(step, current, main, parsed.review, {
      http: httpFor(tenantId, () => current),
      mainSid: mainKey.accountSid,
      primaryProfileSid: primaryProfileSid(),
      inboundUrl,
      save: async (patch: TextingSetupPatch) => {
        const { data, error } = await db().from('texting_setups').update(patch).eq('id', setupId).select('*')
        if (error || !data?.length) throw new Error(`could not save ${Object.keys(patch).join(', ')}: ${error?.message ?? 'no row'}`)
        current = data[0] as TextingSetupRow
      },
      saveSecret: async () => {
        throw new Error('the marketing registration makes no secret')
      },
    })

    const stamp = new Date().toISOString()
    let patch: TextingSetupPatch
    if (outcome.kind === 'done') {
      const stepsDone = [...current.marketing_steps_done, step]
      patch = { marketing_steps_done: stepsDone, marketing_status: nextMarketingStep(stepsDone) ? 'running' : 'approved', marketing_last_error: null, marketing_last_error_at: null, marketing_lease_until: null }
    } else if (outcome.kind === 'wait') {
      patch = { marketing_status: 'waiting_review', marketing_lease_until: null, marketing_last_error: null }
    } else if (outcome.kind === 'unreadable') {
      patch = { marketing_status: current.marketing_status === 'running' ? 'waiting_review' : current.marketing_status, marketing_last_error: outcome.error.slice(0, 1000), marketing_last_error_at: stamp, marketing_lease_until: null }
    } else {
      patch = { marketing_status: 'failed', marketing_last_error: outcome.error.slice(0, 1000), marketing_last_error_at: stamp, marketing_lease_until: null }
    }
    if (userId) patch.updated_by = userId
    const { error: endErr } = await db().from('texting_setups').update(patch).eq('id', setupId)
    if (endErr) console.error('[texting] marketing step end', step, endErr.message)

    if (!((outcome.kind === 'wait' || outcome.kind === 'unreadable') && current.marketing_status === 'waiting_review')) {
      await logAudit({
        tenantId,
        userId,
        action: 'texting_marketing_step',
        tableName: 'texting_setups',
        recordId: setupId,
        changes: {
          step,
          outcome: outcome.kind,
          error: outcome.kind === 'failed' || outcome.kind === 'unreadable' ? outcome.error.slice(0, 300) : null,
          campaign_status: current.marketing_campaign_status,
        },
      })
    }
    const status = patch.marketing_status ?? current.marketing_status
    return {
      ok: outcome.kind !== 'failed' && outcome.kind !== 'unreadable',
      step: null,
      status: status === 'none' ? null : status,
      error: outcome.kind === 'failed' || outcome.kind === 'unreadable' ? outcome.error : null,
      more: outcome.kind === 'done' && status === 'running' && step !== MARKETING_GATE,
    }
  } catch (e) {
    console.error('[texting] marketing run', e instanceof Error ? e.message : e)
    return fail('failed')
  }
}

/** Carry one store's marketing registration as far as it goes now (the hourly job). */
async function advanceMarketing(tenantId: string): Promise<RunResult> {
  let last: RunResult = { ok: false, step: null, status: null, error: 'not_running', more: false }
  for (let i = 0; i < 10; i++) {
    last = await runNextMarketingStep(tenantId, null)
    if (!last.ok || last.status !== 'running') break
  }
  return last
}

export type TextingView = {
  row: (Omit<TextingSetupRow, 'review'> & { review: TextingReview | Record<string, unknown> | null }) | null
  prefill: TextingPrefill | null
  primary: PrimaryProfileState
  platformReady: boolean
  next: StepKey | null
  /** The card's lines, worked out here (the page gets a submitted review with the EIN masked). */
  groups: Array<{ key: string; state: 'done' | 'current' | 'todo' }>
  /** A business profile made by hand in the console may be used now (`adoptExistingProfile`). */
  canAdopt: boolean
  /** The marketing registration (patches/0310): its next step, and the form's starting words. */
  marketing: {
    next: MarketingStep | null
    prefill: MarketingReview | null
    /** A rejected campaign may be fixed and sent again: the form starts from what was sent, with Sol's current description. */
    resubmit: MarketingReview | null
    /** How many campaigns the carriers rejected before (kept, patches/0321). */
    rejectedBefore: number
  }
}

/** The resubmit form's starting words: what was sent, with any line the carriers would read as non-marketing replaced by Sol's. */
function resubmitStart(sent: unknown, fresh: MarketingReview): MarketingReview {
  const s = (sent && typeof sent === 'object' ? sent : {}) as Partial<MarketingReview>
  const description = typeof s.description === 'string' && !notMarketingWord(s.description) ? s.description : fresh.description
  const samples = Array.isArray(s.samples) && s.samples.length ? s.samples.map((x) => (typeof x === 'string' && !notMarketingWord(x) ? x : '')) : fresh.samples
  return {
    description,
    messageFlow: typeof s.messageFlow === 'string' && s.messageFlow ? s.messageFlow : fresh.messageFlow,
    samples,
    areaCode: typeof s.areaCode === 'string' ? s.areaCode : '',
  }
}

/** Everything the Texting tab shows. A submitted EIN goes to the page as its last 4 only. */
export async function loadTextingView(tenantId: string): Promise<TextingView | null> {
  const loaded = await loadSetupRow(tenantId)
  if (!loaded.ok) return null
  const [prefill, primary] = await Promise.all([loadPrefill(tenantId), primaryProfileState()])
  const row = loaded.row
  let review: TextingReview | Record<string, unknown> | null = (row?.review as Record<string, unknown> | null) ?? null
  if (row?.submitted_at && review && typeof review.ein === 'string') review = { ...review, ein: `•••••${einLast4(review.ein)}` }
  const parsed = row ? reviewFromJson(row.review) : null
  return {
    row: row ? { ...row, review } : null,
    prefill,
    primary,
    platformReady: platformTwilio() != null,
    next: row && parsed ? nextStep({ steps_done: row.steps_done, review: parsed }) : null,
    groups: row && parsed ? STEP_GROUPS.map((g) => ({ key: g.key, state: groupState(g, { steps_done: row.steps_done, review: parsed }) })) : [],
    canAdopt:
      !!row?.submitted_at &&
      !!row.subaccount_sid &&
      !!row.api_key_sid &&
      ['running', 'failed'].includes(row.status) &&
      canAdoptProfile({ steps_done: row.steps_done, review: parsed, customer_profile_sid: row.customer_profile_sid }),
    marketing: {
      next: row?.marketing_submitted_at ? nextMarketingStep(row.marketing_steps_done) : null,
      prefill: parsed ? defaultMarketingReview(parsed.storeName, (row?.phone_number ?? '').replace(/\D/g, '').slice(-10, -7)) : null,
      resubmit: row && parsed && canResubmitMarketing(row) ? resubmitStart(row.marketing_review, defaultMarketingReview(parsed.storeName, '')) : null,
      rejectedBefore: row?.marketing_failed_campaigns.length ?? 0,
    },
  }
}
