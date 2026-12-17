/**
 * Letters to CRM prospects (patches/0294; Eddy, 2026-12-17: Sunbiz leads have
 * no phone or email, so the first contact is a printed letter). Pure —
 * letters.test.ts. The lists below are ALSO CHECKs in 0294: change both.
 *
 * - A TEMPLATE (`crm_letter_templates`) is a reusable letter with
 *   `{{variables}}`; a LETTER (`crm_letters`) is one prospect's letter with
 *   every variable filled, kept so it can be printed again exactly.
 * - Three ways to start a letter: a template, the AI writer (a DRAFT the
 *   person reads and edits before it is saved — rule 7), or typed by hand.
 * - The printed page adds the letterhead, the date and the recipient's
 *   address by itself: a letter's body starts at the greeting.
 */

export const LETTER_KINDS = ['first_contact', 'follow_up', 'promotion', 'custom'] as const
export type LetterKind = (typeof LETTER_KINDS)[number]

export const LETTER_LANGUAGES = ['en', 'es'] as const
export type LetterLanguage = (typeof LETTER_LANGUAGES)[number]

export const LETTER_SOURCES = ['template', 'ai', 'manual'] as const
export type LetterSource = (typeof LETTER_SOURCES)[number]

export const LETTER_BODY_MAX = 6000
export const LETTER_TITLE_MAX = 120

/** The variables a template may use; anything else left in `{{…}}` is refused. */
export const LETTER_VARIABLES = [
  'company',
  'contact',
  'city',
  'date',
  'sender_name',
  'sol_company',
  'sol_phone',
  'sol_email',
  'sol_website',
  'promo_name',
  'promo_per_state',
  'promo_months',
  'promo_until',
] as const
export type LetterVariable = (typeof LETTER_VARIABLES)[number]

export type LetterLead = {
  company_name: string
  contact_name: string | null
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
}

export type LetterSol = { company: string; phone: string; email: string; website: string; address: string }
export type LetterPromo = { name: string; perState: number; months: number; openUntil: string | null }

const VAR = /\{\{\s*([a-z_]+)\s*\}\}/g

/** "MIAMI" → "Miami"; a name already in mixed case is kept. */
export function titleCase(s: string): string {
  const t = s.trim()
  if (t === '' || t !== t.toUpperCase()) return t
  return t.toLowerCase().replace(/(^|[\s\-/.(])([a-zà-ÿ])/g, (_, a: string, b: string) => a + b.toUpperCase())
}

/** A web address as it is written on paper: no "https://", no closing slash. */
export function bareSite(url: string): string {
  return url.trim().replace(/^https:\/\//, '').replace(/\/$/, '')
}

/** A date written for a letter: "December 17, 2026" / "17 de diciembre de 2026" (UTC parts of YYYY-MM-DD). */
export function letterDate(ymd: string, language: LetterLanguage): string {
  const d = new Date(`${ymd}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return ymd
  return new Intl.DateTimeFormat(language === 'es' ? 'es-US' : 'en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(d)
}

/** Every variable's value for one prospect. An empty one stays '' (fillLetter reports it). */
export function letterVars(args: {
  lead: LetterLead
  sol: LetterSol
  promo: LetterPromo
  senderName: string
  today: string
  language: LetterLanguage
}): Record<LetterVariable, string> {
  const { lead, sol, promo, language } = args
  return {
    company: lead.company_name.trim(),
    // No contact on file (a Sunbiz lead): a neutral greeting, never a made-up name.
    contact: lead.contact_name?.trim() || (language === 'es' ? 'propietario(a)' : 'Business Owner'),
    city: lead.city ? titleCase(lead.city) : '',
    date: letterDate(args.today, language),
    sender_name: args.senderName.trim() || sol.company,
    sol_company: sol.company,
    sol_phone: sol.phone,
    sol_email: sol.email,
    sol_website: bareSite(sol.website),
    promo_name: promo.name,
    promo_per_state: String(promo.perState),
    promo_months: String(promo.months),
    promo_until: promo.openUntil ? letterDate(promo.openUntil, language) : '',
  }
}

/** The `{{names}}` a text uses that are not variables (a typo, or something made up). */
export function unknownVariables(body: string): string[] {
  const known = new Set<string>(LETTER_VARIABLES)
  const out = new Set<string>()
  for (const m of body.matchAll(VAR)) if (!known.has(m[1])) out.add(m[1])
  return [...out].sort()
}

/**
 * Fill a template. `empty` = variables the text uses whose value is blank
 * (e.g. Sol's phone not set on Admin > Contact): the letter would print with
 * a hole, so the screen says so. Unknown `{{names}}` are left as typed and
 * listed in `unknown`.
 */
export function fillLetter(
  body: string,
  vars: Record<LetterVariable, string>,
): { text: string; empty: LetterVariable[]; unknown: string[] } {
  const empty = new Set<LetterVariable>()
  const text = body.replace(VAR, (whole, name: string) => {
    if (!(LETTER_VARIABLES as readonly string[]).includes(name)) return whole
    const v = vars[name as LetterVariable]
    if (v === '') empty.add(name as LetterVariable)
    return v
  })
  return { text, empty: [...empty].sort(), unknown: unknownVariables(body) }
}

/** Any `{{…}}` left: a letter with one is never saved (it would print as typed). */
export function hasPlaceholder(text: string): boolean {
  return /\{\{[^}]*\}\}/.test(text)
}

/** The recipient block as it prints (and shows through a window envelope). */
export function recipientLines(lead: LetterLead): string[] {
  const cityLine = [lead.city ? titleCase(lead.city) : '', [lead.state?.trim().toUpperCase(), lead.zip?.trim()].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ')
  return [
    lead.contact_name?.trim() ?? '',
    lead.company_name.trim(),
    lead.address ? titleCase(lead.address) : '',
    cityLine,
  ].filter((l) => l !== '')
}

/** What a mailing address still needs (street, city, state, zip). */
export function missingAddress(lead: LetterLead): Array<'address' | 'city' | 'state' | 'zip'> {
  const out: Array<'address' | 'city' | 'state' | 'zip'> = []
  if (!lead.address?.trim()) out.push('address')
  if (!lead.city?.trim()) out.push('city')
  if (!lead.state?.trim()) out.push('state')
  if (!lead.zip?.trim()) out.push('zip')
  return out
}

/** A letter's body as paragraphs (blank line = new paragraph; single line breaks kept). */
export function letterParagraphs(body: string): string[] {
  return body
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p !== '')
}

/** Clean what a person typed (or the AI wrote) into a body: trimmed, CRLF → LF, at most two blank lines. */
export function cleanLetterBody(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (text.length < 20 || text.length > LETTER_BODY_MAX) return null
  return text
}
