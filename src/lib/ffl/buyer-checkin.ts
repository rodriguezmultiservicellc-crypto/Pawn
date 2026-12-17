/**
 * Firearm buyer check-in before the visit (patches/0298; Eddy, 2026-12-17).
 * Pure — buyer-checkin.test.ts. Reads / writes: buyer-checkin-server.ts.
 *
 * NOT a Form 4473 (see the patch header): the buyer's own identifying
 * details, typed by the buyer from an emailed link or a QR code, so the
 * counter has them ready. It never asks the form's yes / no eligibility
 * questions and never takes a signature, a Social Security number or an alien
 * number — do not add them here. The buyer completes and signs the real form
 * in the store. The lists below mirror what the form asks for those details;
 * nothing here is sent to anyone but the store.
 */

import { createHash, randomBytes } from 'node:crypto'

/** How long a link can be opened and filled. */
export const CHECKIN_LINK_DAYS = 7
/** Answers are cleared this long after the link was made, whatever its state. */
export const CHECKIN_KEEP_DAYS = 30

export const SEXES = ['male', 'female', 'non_binary'] as const
export const ETHNICITIES = ['hispanic', 'not_hispanic'] as const
export const RACES = ['american_indian', 'asian', 'black', 'pacific_islander', 'white'] as const
export const CITY_LIMITS = ['yes', 'no', 'unknown'] as const

export type BuyerAnswers = {
  last_name: string
  first_name: string
  /** '' = no middle name. */
  middle_name: string
  street: string
  city: string
  state: string
  zip: string
  county: string
  in_city_limits: (typeof CITY_LIMITS)[number]
  /** Born in the U.S.: city + state. Born abroad: country. */
  birth_city: string
  birth_state: string
  birth_country: string
  height_ft: number
  height_in: number
  weight_lbs: number
  sex: (typeof SEXES)[number]
  /** YYYY-MM-DD. */
  birth_date: string
  ethnicity: (typeof ETHNICITIES)[number]
  races: Array<(typeof RACES)[number]>
  /** 'usa' or the country's name. */
  citizenship: string
}

export type AnswerField = keyof BuyerAnswers

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const int = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,3}$/.test(v.trim()) ? Number(v.trim()) : NaN)
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | null => (list as readonly unknown[]).includes(v) ? (v as T) : null

/**
 * What the buyer typed, cleaned and checked. `today` = the store's day
 * (YYYY-MM-DD). Answers the fields that are wrong; the answers only when
 * none is. Ages are NOT judged here (the law's ages depend on the firearm):
 * only that the date is a real past date.
 */
export function cleanAnswers(raw: unknown, today: string): { ok: true; answers: BuyerAnswers } | { ok: false; fields: AnswerField[] } {
  const r = (raw ?? {}) as Record<string, unknown>
  const bad: AnswerField[] = []
  const need = (k: AnswerField, v: string) => {
    if (v === '') bad.push(k)
    return v
  }
  const last_name = need('last_name', text(r.last_name, 60))
  const first_name = need('first_name', text(r.first_name, 60))
  const middle_name = text(r.middle_name, 60)
  const street = need('street', text(r.street, 120))
  const city = need('city', text(r.city, 80))
  const state = text(r.state, 2).toUpperCase()
  if (!/^[A-Z]{2}$/.test(state)) bad.push('state')
  const zip = text(r.zip, 10)
  if (!/^\d{5}(-\d{4})?$/.test(zip)) bad.push('zip')
  const county = need('county', text(r.county, 80))
  const in_city_limits = oneOf(r.in_city_limits, CITY_LIMITS)
  if (!in_city_limits) bad.push('in_city_limits')

  const birth_country = text(r.birth_country, 80)
  const birth_city = text(r.birth_city, 80)
  const birth_state = text(r.birth_state, 2).toUpperCase()
  // Born in the U.S. (city + state) OR abroad (country) — one of the two, whole.
  if (birth_country === '') {
    if (birth_city === '') bad.push('birth_city')
    if (!/^[A-Z]{2}$/.test(birth_state)) bad.push('birth_state')
  }

  const height_ft = int(r.height_ft)
  const height_in = int(r.height_in)
  if (!(height_ft >= 3 && height_ft <= 8)) bad.push('height_ft')
  if (!(height_in >= 0 && height_in <= 11)) bad.push('height_in')
  const weight_lbs = int(r.weight_lbs)
  if (!(weight_lbs >= 50 && weight_lbs <= 700)) bad.push('weight_lbs')
  const sex = oneOf(r.sex, SEXES)
  if (!sex) bad.push('sex')

  const birth_date = text(r.birth_date, 10)
  const t = /^\d{4}-\d{2}-\d{2}$/.test(birth_date) ? Date.parse(`${birth_date}T00:00:00Z`) : NaN
  const realDate = Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === birth_date
  if (!realDate || birth_date >= today || birth_date < '1900-01-01') bad.push('birth_date')

  const ethnicity = oneOf(r.ethnicity, ETHNICITIES)
  if (!ethnicity) bad.push('ethnicity')
  const races = Array.isArray(r.races) ? RACES.filter((x) => (r.races as unknown[]).includes(x)) : []
  if (races.length === 0) bad.push('races')
  const citizenship = need('citizenship', text(r.citizenship, 80))

  if (bad.length > 0 || !in_city_limits || !sex || !ethnicity) return { ok: false, fields: [...new Set(bad)] }
  return {
    ok: true,
    answers: {
      last_name, first_name, middle_name, street, city, state, zip, county, in_city_limits,
      birth_city: birth_country === '' ? birth_city : '',
      birth_state: birth_country === '' ? birth_state : '',
      birth_country,
      height_ft, height_in, weight_lbs, sex, birth_date, ethnicity, races, citizenship,
    },
  }
}

/** Stored answers, read back safely (an older shape or junk = null). */
export function storedAnswers(raw: unknown): BuyerAnswers | null {
  const r = cleanAnswers(raw, '9999-12-31')
  return r.ok ? r.answers : null
}

// ── The link ────────────────────────────────────────────────────────────

/** A new link code (shown once, in the link) and what is stored of it. */
export function newCheckinToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashCheckinToken(token) }
}

export function hashCheckinToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** The shape of a link code (43 url-safe characters). */
export function isCheckinToken(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v)
}

export type CheckinState = 'waiting' | 'submitted' | 'expired' | 'closed' | 'cancelled'

/** Where a link stands now. An unfilled link past its last day is expired. */
export function checkinState(row: { status: string; expires_at: string }, now: string): CheckinState {
  if (row.status === 'closed' || row.status === 'cancelled') return row.status
  if (row.status === 'submitted') return 'submitted'
  return Date.parse(now) > Date.parse(row.expires_at) ? 'expired' : 'waiting'
}

/** May the buyer still open the form and send (or correct) their details? */
export function buyerMayFill(row: { status: string; expires_at: string }, now: string): boolean {
  if (row.status !== 'waiting' && row.status !== 'submitted') return false
  return Date.parse(now) <= Date.parse(row.expires_at)
}

/** Answers older than the keep window are cleared (closing the link does it). */
export function pastKeepWindow(createdAt: string, now: string): boolean {
  return Date.parse(now) - Date.parse(createdAt) > CHECKIN_KEEP_DAYS * 86_400_000
}
