/**
 * Text campaigns (patches/0310; CLAUDE.md rule 83) — the rules, pure and
 * tested. The browser may import this file.
 *
 * A campaign text is a MARKETING text: who may get one is decided ONLY by
 * messageBlock('sms', …) (src/lib/clienteling/messages.ts, rule 68) — the
 * same function as a salesperson's typed text — when the list is built AND
 * again for each text at send time.
 */

import { messageBlock, hasVariable, type MessageBlock, type MessageFacts } from '@/lib/clienteling/messages'
import { withComplianceFooter } from '@/lib/twilio/compliance'
import { phoneKey, sendableNumber } from '@/lib/inbox/phone'
import { smsParts } from './sms-parts'

export const CAMPAIGN_STATUSES = ['draft', 'queued', 'sending', 'paused', 'done', 'stopped'] as const
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]

export const PAUSED_REASONS = ['person', 'credit', 'registration'] as const
export type PausedReason = (typeof PAUSED_REASONS)[number]

export const RECIPIENT_STATUSES = ['queued', 'sending', 'sent', 'failed', 'skipped', 'unknown'] as const
export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number]

/** Why a text did not go — ALSO the CHECK on text_campaign_recipients.skip_reason (patches/0310): change both. */
export const SKIP_REASONS = [
  'do_not_contact',
  'banned',
  'no_contact',
  'no_marketing',
  'no_text_consent',
  'no_phone',
  'phone_changed',
  'customer_gone',
  'opted_out',
  'stopped',
] as const
export type SkipReason = (typeof SKIP_REASONS)[number]

export const NAME_MAX = 80
/** The words a person types; the store's name and the STOP line are added after. */
export const BODY_MAX = 600
/** One campaign's list (the database refuses more). */
export const AUDIENCE_MAX = 5000
/** At most this many parts per text (the database's CHECK). */
export const PARTS_MAX = 10
/** Texts go out only from 9:00 to 19:59 in the store's timezone (text_campaign_claim). */
export const SEND_FROM_HOUR = 9
export const SEND_UNTIL_HOUR = 20

// ── The text as it goes out ────────────────────────────────────────────

/**
 * The words with the store's name first when they do not already say it (a
 * carrier rule: every message names its sender), then the STOP line in the
 * customer's language — exactly what sendSms sends with `alwaysFooter`.
 */
export function campaignText(body: string, language: 'en' | 'es', storeName: string): string {
  const words = body.trim()
  const name = storeName.trim()
  const named = name && !words.toLowerCase().includes(name.toLowerCase()) ? `${name}: ${words}` : words
  return withComplianceFooter(named, language, { always: true })
}

/** The words before the STOP line (what dispatchCampaignText hands to sendSms). */
export function campaignWords(body: string, storeName: string): string {
  const words = body.trim()
  const name = storeName.trim()
  return name && !words.toLowerCase().includes(name.toLowerCase()) ? `${name}: ${words}` : words
}

export function campaignParts(body: string, language: 'en' | 'es', storeName: string): number {
  return smsParts(campaignText(body, language, storeName)).parts
}

export type CampaignError =
  | 'name_required'
  | 'name_too_long'
  | 'body_required'
  | 'body_too_long'
  | 'unfilled_variable'
  | 'too_many_parts'

export type CleanCampaign = {
  name: string
  bodyEn: string
  bodyEs: string | null
  partsEn: number
  partsEs: number | null
}

export function cleanCampaign(
  input: { name: string; bodyEn: string; bodyEs: string },
  storeName: string,
): { ok: true; value: CleanCampaign } | { ok: false; error: CampaignError; field: 'name' | 'bodyEn' | 'bodyEs' } {
  const name = String(input.name ?? '').trim()
  if (name === '') return { ok: false, error: 'name_required', field: 'name' }
  if (name.length > NAME_MAX) return { ok: false, error: 'name_too_long', field: 'name' }
  const bodyEn = String(input.bodyEn ?? '').trim()
  const es = String(input.bodyEs ?? '').trim()
  if (bodyEn === '') return { ok: false, error: 'body_required', field: 'bodyEn' }
  for (const [field, text] of [['bodyEn', bodyEn], ['bodyEs', es]] as const) {
    if (text.length > BODY_MAX) return { ok: false, error: 'body_too_long', field }
    if (hasVariable(text)) return { ok: false, error: 'unfilled_variable', field }
  }
  const partsEn = campaignParts(bodyEn, 'en', storeName)
  const partsEs = es ? campaignParts(es, 'es', storeName) : null
  if (partsEn > PARTS_MAX) return { ok: false, error: 'too_many_parts', field: 'bodyEn' }
  if (partsEs != null && partsEs > PARTS_MAX) return { ok: false, error: 'too_many_parts', field: 'bodyEs' }
  return { ok: true, value: { name, bodyEn, bodyEs: es || null, partsEn, partsEs } }
}

// ── Who is on the list ─────────────────────────────────────────────────

export type AudienceFilter = {
  /** Customers whose language is this; 'all' = everyone. */
  language: 'all' | 'en' | 'es'
  /** Last completed purchase: any time / within the last N days / not within the last N days (or never). */
  lastPurchase: 'any' | 'within' | 'not_within'
  lastPurchaseDays: number
  /** Only customers with a pawn ticket on file. */
  pawnCustomers: boolean
  /** Only customers with a layaway open now. */
  openLayaway: boolean
  /** Birthday in this month (1-12), or null. */
  birthdayMonth: number | null
  /** 'any', 'none' (no salesperson), or one person's id. */
  salesperson: string
  /** Leave out phones that got a text of these earlier campaigns. */
  excludeCampaigns: string[]
}

export const DEFAULT_FILTER: AudienceFilter = {
  language: 'all',
  lastPurchase: 'any',
  lastPurchaseDays: 90,
  pawnCustomers: false,
  openLayaway: false,
  birthdayMonth: null,
  salesperson: 'any',
  excludeCampaigns: [],
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The filter from a form / the stored JSON: unknown values fall back to the default. */
export function cleanAudienceFilter(raw: unknown): AudienceFilter {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const days = Number(r.lastPurchaseDays)
  const month = Number(r.birthdayMonth)
  const sp = typeof r.salesperson === 'string' ? r.salesperson : 'any'
  return {
    language: r.language === 'en' || r.language === 'es' ? r.language : 'all',
    lastPurchase: r.lastPurchase === 'within' || r.lastPurchase === 'not_within' ? r.lastPurchase : 'any',
    lastPurchaseDays: Number.isInteger(days) && days >= 1 && days <= 3650 ? days : DEFAULT_FILTER.lastPurchaseDays,
    pawnCustomers: r.pawnCustomers === true,
    openLayaway: r.openLayaway === true,
    birthdayMonth: Number.isInteger(month) && month >= 1 && month <= 12 ? month : null,
    salesperson: sp === 'none' || UUID.test(sp) ? sp : 'any',
    excludeCampaigns: Array.isArray(r.excludeCampaigns)
      ? [...new Set(r.excludeCampaigns.filter((x): x is string => typeof x === 'string' && UUID.test(x)))].slice(0, 20)
      : [],
  }
}

export type AudienceCustomer = MessageFacts & {
  id: string
  phone: string | null
  language: string | null
}

export type AudienceVerdict =
  | { ok: true; phone: string; key: string; language: 'en' | 'es' }
  | { ok: false; reason: MessageBlock }

/** May this customer get a campaign text, and to which number? */
export function audienceVerdict(c: AudienceCustomer): AudienceVerdict {
  const key = phoneKey(c.phone)
  const block = messageBlock('sms', { ...c, hasPhone: !!key })
  if (block) return { ok: false, reason: block }
  const phone = key ? sendableNumber(c.phone, key) : null
  if (!key || !phone) return { ok: false, reason: 'no_phone' }
  return { ok: true, phone, key, language: c.language === 'es' ? 'es' : 'en' }
}

export type AudienceRow = { customer_id: string; phone: string; language: 'en' | 'es' }

export type AudienceResult = {
  rows: AudienceRow[]
  /** How many were left out, by reason ('shared_phone' = another customer on the list has that phone; 'already_sent' = an excluded campaign texted it). */
  leftOut: Partial<Record<MessageBlock | 'shared_phone' | 'already_sent', number>>
  /** More than AUDIENCE_MAX could receive it: the list was cut. */
  cut: number
}

/**
 * The list from the customers the filters kept: each through audienceVerdict,
 * one row per phone (the first customer wins), phones an excluded campaign
 * already texted left out, at most AUDIENCE_MAX.
 */
export function buildAudience(customers: AudienceCustomer[], alreadySent: ReadonlySet<string>): AudienceResult {
  const rows: AudienceRow[] = []
  const seen = new Set<string>()
  const leftOut: AudienceResult['leftOut'] = {}
  let cut = 0
  const bump = (k: keyof AudienceResult['leftOut']) => {
    leftOut[k] = (leftOut[k] ?? 0) + 1
  }
  for (const c of customers) {
    const v = audienceVerdict(c)
    if (!v.ok) {
      bump(v.reason)
      continue
    }
    if (alreadySent.has(v.key)) {
      bump('already_sent')
      continue
    }
    if (seen.has(v.key)) {
      bump('shared_phone')
      continue
    }
    seen.add(v.key)
    if (rows.length >= AUDIENCE_MAX) {
      cut++
      continue
    }
    rows.push({ customer_id: c.id, phone: v.phone, language: v.language })
  }
  return { rows, leftOut, cut }
}

/**
 * At send time: the customer as they are NOW against the row frozen when the
 * list was built. A changed phone is skipped (the yes was for that number).
 */
export function sendVerdict(
  frozen: { phone: string },
  now: (AudienceCustomer & { deleted: boolean }) | null,
): { ok: true } | { ok: false; reason: SkipReason } {
  if (!now || now.deleted) return { ok: false, reason: 'customer_gone' }
  const v = audienceVerdict(now)
  if (!v.ok) return { ok: false, reason: v.reason === 'no_email' ? 'no_phone' : v.reason }
  if (v.key !== phoneKey(frozen.phone)) return { ok: false, reason: 'phone_changed' }
  return { ok: true }
}

// ── Money ──────────────────────────────────────────────────────────────

/** A numeric(18,4) from the database ("12.3400") as whole cents, rounded half up; null when not a number. */
export function toCents(v: string | number | null | undefined): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return null
  return Math.round(n * 100 + (n >= 0 ? 1e-9 : -1e-9))
}

/** "$12.34" (always two decimals; a negative as "-$1.20"). */
export function moneyText(cents: number): string {
  const s = (Math.abs(cents) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
  return cents < 0 ? `-${s}` : s
}

/** A rate per part in a person's words: "$0.02" or "$0.015". */
export function rateText(rate: string | number): string {
  const n = Number(rate)
  if (!Number.isFinite(n)) return '—'
  const s = n.toFixed(4).replace(/0{1,2}$/, '')
  return `$${s}`
}

export const TOPUP_CHOICES = [25, 50, 100] as const
export const TOPUP_MIN = 10
export const TOPUP_MAX = 1000

/** A top-up amount typed or picked: whole dollars TOPUP_MIN..TOPUP_MAX, else null. */
export function cleanTopup(raw: unknown): number | null {
  const n = Number(String(raw ?? '').replace(/[$,\s]/g, ''))
  if (!Number.isInteger(n) || n < TOPUP_MIN || n > TOPUP_MAX) return null
  return n
}

/** The store's low-balance line: its own, else Sol's default. */
export function lowLine(own: string | number | null, platformDefault: string | number | null): number | null {
  return toCents(own) ?? toCents(platformDefault)
}

/** Tell the owners now? Under the line, and not told since the last top-up. */
export function lowBalanceDue(balanceCents: number, lineCents: number | null, notifiedAt: string | null): boolean {
  return lineCents != null && lineCents > 0 && balanceCents < lineCents && !notifiedAt
}

/** A statement, newest first, with the balance after each line (worked back from the balance now). */
export function withBalanceAfter<T extends { amountCents: number }>(balanceCents: number, lines: ReadonlyArray<T>): Array<T & { after: number }> {
  const out: Array<T & { after: number }> = []
  let after = balanceCents
  for (const l of lines) {
    out.push({ ...l, after })
    after -= l.amountCents
  }
  return out
}
