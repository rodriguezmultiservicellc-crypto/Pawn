/**
 * Sales CRM: a text or email a salesperson types to a customer, and the
 * store's ready-made messages (patches/0245; CLAUDE.md rules 39 and 68).
 * Pure — the browser may import it.
 */

import { notSetUpCode, type NotSetUpCode } from '@/lib/comms/set-up'

export type MessageChannelChoice = 'sms' | 'email'

/** The longest text the Sales CRM sends; also the CHECK on clienteling_snippets' bodies. */
export const TEXT_MAX = 600
export const EMAIL_MAX = 5000
export const SUBJECT_MAX = 150

// ── Who may be written to ───────────────────────────────────────────────────

export type MessageFacts = {
  /** customer_preferences.no_followups: "Do not contact for sales". */
  noFollowups: boolean
  /** customers.is_banned: the store's other marketing senders skip a banned customer too. */
  isBanned: boolean
  /** customers.comm_preference; 'none' = no contact at all. */
  commPreference: string | null
  /** customers.marketing_opt_in: "Opted in to marketing". */
  marketingOptIn: boolean
  /** customers.text_consent: 'yes' | 'no' | 'not_asked'. */
  textConsent: string
  hasPhone: boolean
  hasEmail: boolean
}

export type MessageBlock = 'do_not_contact' | 'banned' | 'no_contact' | 'no_marketing' | 'no_text_consent' | 'no_phone' | 'no_email'

/**
 * Why a Sales CRM message may NOT go to this customer on this channel, or
 * null when it may. A Sales CRM message is a marketing message (Eddy's open
 * question 1, answered the careful way on 2026-12-15): it needs the
 * customer's yes to marketing; a text needs the recorded yes to texts too
 * (rule 39 — dispatchMessage checks that one again, whatever this says).
 */
export function messageBlock(channel: MessageChannelChoice, f: MessageFacts): MessageBlock | null {
  if (f.noFollowups) return 'do_not_contact'
  if (f.isBanned) return 'banned'
  if (f.commPreference === 'none') return 'no_contact'
  if (channel === 'sms') {
    if (!f.hasPhone) return 'no_phone'
    if (f.textConsent !== 'yes') return 'no_text_consent'
  } else if (!f.hasEmail) {
    return 'no_email'
  }
  if (!f.marketingOptIn) return 'no_marketing'
  return null
}

/** A reason about the customer (`messageBlock`), or the store has not set the channel up. */
export type ContactBlock = MessageBlock | NotSetUpCode

/**
 * Why the Contact card draws a channel disabled: the customer's reason first
 * (`messageBlock`), then the store's — email / texting not set up in Settings
 * → Communications. `storeSetUp` null = not known (a read failed): the
 * channel stays usable and the send itself says whether it is set up.
 */
export function contactBlock(channel: MessageChannelChoice, f: MessageFacts, storeSetUp: boolean | null): ContactBlock | null {
  const block = messageBlock(channel, f)
  if (block) return block
  return storeSetUp === false ? notSetUpCode(channel) : null
}

// ── The message a person typed ──────────────────────────────────────────────

/** A `{{…}}` still in the words: a ready-made message that was not filled in. */
export function hasVariable(text: string): boolean {
  return /\{\{[^}]*\}\}/.test(text)
}

export type MessageError =
  | 'bad_channel'
  | 'body_required'
  | 'body_too_long'
  | 'subject_required'
  | 'subject_too_long'
  | 'unfilled_variable'
export type CleanMessage = { channel: MessageChannelChoice; subject: string | null; body: string }

export function cleanClientMessage(input: {
  channel: string
  subject: string
  body: string
}): { ok: true; value: CleanMessage } | { ok: false; error: MessageError } {
  if (input.channel !== 'sms' && input.channel !== 'email') return { ok: false, error: 'bad_channel' }
  const channel: MessageChannelChoice = input.channel
  const body = String(input.body ?? '').trim()
  if (body === '') return { ok: false, error: 'body_required' }
  if (body.length > (channel === 'sms' ? TEXT_MAX : EMAIL_MAX)) return { ok: false, error: 'body_too_long' }
  let subject: string | null = null
  if (channel === 'email') {
    subject = String(input.subject ?? '').trim()
    if (subject === '') return { ok: false, error: 'subject_required' }
    if (subject.length > SUBJECT_MAX) return { ok: false, error: 'subject_too_long' }
  }
  if (hasVariable(body) || (subject !== null && hasVariable(subject))) return { ok: false, error: 'unfilled_variable' }
  return { ok: true, value: { channel, subject, body } }
}

// ── Ready-made messages ─────────────────────────────────────────────────────

export const SNIPPET_VARIABLES = ['first_name', 'shop_name', 'salesperson', 'shop_phone'] as const
export type SnippetVariable = (typeof SNIPPET_VARIABLES)[number]
/** null = the words are not known: the variable stays as typed, and a message with a `{{…}}` left in it is refused. */
export type SnippetVars = Record<SnippetVariable, string | null>

const isVariable = (name: string): name is SnippetVariable => (SNIPPET_VARIABLES as ReadonlyArray<string>).includes(name)

/**
 * Puts the real words in place of the known variables. An unknown `{{…}}`,
 * and a known one whose words are not known (null), stays as typed, so the
 * person sees it and types the words.
 */
export function fillSnippet(body: string, vars: SnippetVars): string {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, name: string) => (isVariable(name) ? vars[name] ?? whole : whole))
}

/**
 * The name a message to a CUSTOMER is signed with ({{salesperson}}): the
 * person's full name, else their username — never an email address. null =
 * none on file: the variable then stays as typed (`fillSnippet`) and the
 * message is refused until the person types the words.
 */
export function signingName(p: { full_name: string | null; username: string | null } | null): string | null {
  for (const v of [p?.full_name, p?.username]) {
    const name = (v ?? '').trim()
    if (name !== '' && !name.includes('@')) return name
  }
  return null
}

/** The names inside `{{…}}` that are not variables the program knows. */
export function unknownVariables(body: string): string[] {
  const out: string[] = []
  for (const m of body.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) {
    if (!isVariable(m[1]) && !out.includes(m[1])) out.push(m[1])
  }
  return out
}

/** The words for this customer: Spanish when they speak it and the store wrote it, else English. */
export function snippetText(s: { body_en: string; body_es: string | null }, language: 'en' | 'es'): string {
  return language === 'es' && s.body_es ? s.body_es : s.body_en
}

export const SNIPPET_TITLE_MAX = 60

export type SnippetError =
  | 'snippet_title_required'
  | 'snippet_title_too_long'
  | 'snippet_body_required'
  | 'snippet_body_too_long'
  | 'snippet_bad_variable'
export type CleanSnippet = { title: string; body_en: string; body_es: string | null }

export function cleanSnippet(input: {
  title: string
  body_en: string
  body_es: string
}): { ok: true; value: CleanSnippet } | { ok: false; error: SnippetError } {
  const title = String(input.title ?? '').trim()
  if (title === '') return { ok: false, error: 'snippet_title_required' }
  if (title.length > SNIPPET_TITLE_MAX) return { ok: false, error: 'snippet_title_too_long' }
  const en = String(input.body_en ?? '').trim()
  const es = String(input.body_es ?? '').trim()
  if (en === '') return { ok: false, error: 'snippet_body_required' }
  if (en.length > TEXT_MAX || es.length > TEXT_MAX) return { ok: false, error: 'snippet_body_too_long' }
  if (unknownVariables(en).length > 0 || unknownVariables(es).length > 0) return { ok: false, error: 'snippet_bad_variable' }
  return { ok: true, value: { title, body_en: en, body_es: es === '' ? null : es } }
}

/** What "Start with four examples" adds to a store with none. */
export const EXAMPLE_SNIPPETS: ReadonlyArray<{ title: string; body_en: string; body_es: string }> = [
  {
    title: 'Piece is in',
    body_en: 'Hi {{first_name}}, it\'s {{salesperson}} from {{shop_name}}. The piece you asked about is in. Come by when you can and I\'ll have it ready for you.',
    body_es: 'Hola {{first_name}}, le escribe {{salesperson}} de {{shop_name}}. Ya llegó la pieza por la que preguntó. Pase cuando pueda y se la tengo lista.',
  },
  {
    title: 'Thank you',
    body_en: 'Hi {{first_name}}, thank you for your purchase at {{shop_name}}. If anything needs adjusting, ask for me. {{salesperson}}',
    body_es: 'Hola {{first_name}}, gracias por su compra en {{shop_name}}. Si algo necesita ajuste, pregunte por mí. {{salesperson}}',
  },
  {
    title: 'Appointment reminder',
    body_en: 'Hi {{first_name}}, a reminder of your appointment at {{shop_name}}. If you need another time, call us at {{shop_phone}}. {{salesperson}}',
    body_es: 'Hola {{first_name}}, le recordamos su cita en {{shop_name}}. Si necesita otra hora, llámenos al {{shop_phone}}. {{salesperson}}',
  },
  {
    title: 'Checking in',
    body_en: 'Hi {{first_name}}, it\'s {{salesperson}} from {{shop_name}}. Just checking in. Is there anything I can help you find?',
    body_es: 'Hola {{first_name}}, le escribe {{salesperson}} de {{shop_name}}. Solo quería saludarle. ¿Hay algo que le pueda ayudar a encontrar?',
  },
]

// ── What the program adds after the words ───────────────────────────────────
// Read by the CUSTOMER, so written here in both languages and picked by the
// customer's language (like the STOP footer in src/lib/twilio/compliance.ts).

const digitsOf = (s: string) => s.replace(/\D/g, '')

/**
 * The last line of a text: how to reach the store, because a reply to the
 * store's texting number is not read. '' when the store has no phone.
 */
export function textEnding(language: 'en' | 'es', shopPhone: string | null): string {
  const phone = (shopPhone ?? '').trim()
  if (digitsOf(phone).length < 7) return ''
  return language === 'es' ? `Llámenos: ${phone}` : `Call us: ${phone}`
}

/** The text as it is sent. The ending is left off when the words already give the store's number. */
export function withTextEnding(body: string, language: 'en' | 'es', shopPhone: string | null): string {
  const ending = textEnding(language, shopPhone)
  if (ending === '') return body
  if (digitsOf(body).includes(digitsOf(shopPhone ?? '').slice(-10))) return body
  return `${body}\n${ending}`
}

/** The email as it is sent: the words, then the line that stops these emails. */
export function withEmailEnding(body: string, language: 'en' | 'es', shopName: string, unsubscribeUrl: string): string {
  const line =
    language === 'es'
      ? `Para dejar de recibir correos como este de ${shopName}: ${unsubscribeUrl}`
      : `To stop getting emails like this from ${shopName}: ${unsubscribeUrl}`
  return `${body}\n\n${line}`
}

/** The subject the form starts with. */
export function defaultSubject(language: 'en' | 'es', shopName: string): string {
  return language === 'es' ? `Un mensaje de ${shopName}` : `A note from ${shopName}`
}
