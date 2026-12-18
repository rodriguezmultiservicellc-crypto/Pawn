/**
 * Two-way texting — the rules (patches/0296; Eddy, 2026-12-17). Pure:
 * text-inbox.test.ts. The Twilio calls are src/lib/twilio/inbound-config.ts,
 * the reads / the reply src/lib/inbox/server.ts, the webhook
 * /api/twilio/inbound/<tenant id>.
 *
 * - An incoming text reaches Sol through the shop's OWN Twilio number: Twilio
 *   POSTs it to the shop's webhook, signed with the shop's auth token
 *   (`validTwilioSignature`) — an unsigned or wrongly signed request is
 *   refused, so nobody can write into a shop's inbox.
 * - A conversation is one PHONE NUMBER (`phoneKey`, the last 10 digits), not a
 *   customer: two customers may share a phone, and a stranger may text.
 * - A reply is a text a person typed. Rule 39 stands: Sol does not text people
 *   who did not agree. A reply goes ONLY to (a) a customer who said yes to
 *   texts, or (b) a number that texted the shop first within
 *   `REPLY_WINDOW_DAYS` (answering their own message). Never to a number that
 *   said STOP, or whose customer record says no (`replyRule`).
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

/** How long after someone's text the shop may still answer it. */
export const REPLY_WINDOW_DAYS = 7
/** Twilio's limit for one message body. */
export const TEXT_BODY_MAX = 1600
/** What a person may type in one reply (a few SMS segments). */
export const REPLY_MAX = 640

// ── Twilio's request signature ──────────────────────────────────────────

/**
 * The signature Twilio puts in X-Twilio-Signature for a form POST
 * (twilio.com/docs/usage/security, checked 2026-12-17): the full URL it
 * called, then every POST parameter sorted by name (case-sensitive) as
 * name + value with no delimiter, HMAC-SHA1 with the account's auth token,
 * Base64.
 */
export function twilioSignature(authToken: string, url: string, params: ReadonlyArray<readonly [string, string]>): string {
  const sorted = [...params].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  let data = url
  for (const [k, v] of sorted) data += k + v
  return createHmac('sha1', authToken).update(Buffer.from(data, 'utf-8')).digest('base64')
}

export function validTwilioSignature(
  authToken: string,
  url: string,
  params: ReadonlyArray<readonly [string, string]>,
  header: string | null,
): boolean {
  if (!authToken || !header) return false
  const want = Buffer.from(twilioSignature(authToken, url, params))
  const got = Buffer.from(header.trim())
  return want.length === got.length && timingSafeEqual(want, got)
}

// ── Numbers ─────────────────────────────────────────────────────────────

export { phoneKey, sendableNumber } from './phone'

/** "(813) 555-0142" for a 10-digit key. */
export function formatPhoneKey(key: string): string {
  return /^\d{10}$/.test(key) ? `(${key.slice(0, 3)}) ${key.slice(3, 6)}-${key.slice(6)}` : key
}

// ── Opt-out words ───────────────────────────────────────────────────────

export type OptOut = 'STOP' | 'START' | 'HELP'

/** Twilio's default keywords for US numbers (docs, 2026-12-17). The whole message must be the word. */
const STOP_WORDS = new Set(['stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit', 'revoke', 'optout'])
const START_WORDS = new Set(['start', 'unstop', 'yes'])
const HELP_WORDS = new Set(['help', 'info'])

/**
 * Is this incoming text an opt-out / opt-in / help word? Twilio says so
 * itself (`OptOutType`) only with Advanced Opt-Out on a Messaging Service, so
 * the body is checked too.
 */
export function optOutOf(body: string, optOutType?: string | null): OptOut | null {
  const t = (optOutType ?? '').trim().toUpperCase()
  if (t === 'STOP' || t === 'START' || t === 'HELP') return t
  const word = body.trim().toLowerCase().replace(/[.!]+$/, '')
  if (STOP_WORDS.has(word)) return 'STOP'
  if (START_WORDS.has(word)) return 'START'
  if (HELP_WORDS.has(word)) return 'HELP'
  return null
}

// ── May the shop answer? ────────────────────────────────────────────────

export type ReplyVerdict =
  | { ok: true; footer: boolean }
  | { ok: false; reason: 'said_stop' | 'consent_no' | 'window_closed' | 'never_wrote' }

/**
 * May a person at the shop text this number now?
 * - The number's last opt word was STOP → no.
 * - A customer with this phone said no to texts → no.
 * - A customer with this phone said YES → yes, any time, no footer.
 * - Otherwise only inside the reply window after their last text, and the
 *   message carries the opt-out footer (they never agreed to texts).
 */
export function replyRule(args: {
  /** Consent of every customer with this phone: 'yes' | 'no' | 'not_asked'. */
  consents: readonly string[]
  /** The number's latest STOP / START word, if any. */
  lastOptWord: OptOut | null
  /** When the number last texted the shop (ISO), if ever. */
  lastInboundAt: string | null
  now: string
}): ReplyVerdict {
  if (args.lastOptWord === 'STOP') return { ok: false, reason: 'said_stop' }
  if (args.consents.includes('no')) return { ok: false, reason: 'consent_no' }
  if (args.consents.includes('yes')) return { ok: true, footer: false }
  if (!args.lastInboundAt) return { ok: false, reason: 'never_wrote' }
  const age = Date.parse(args.now) - Date.parse(args.lastInboundAt)
  if (!Number.isFinite(age) || age > REPLY_WINDOW_DAYS * 86_400_000) return { ok: false, reason: 'window_closed' }
  return { ok: true, footer: true }
}

/** What a person typed, cleaned: trimmed, 1 … REPLY_MAX characters. */
export function cleanReply(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.replace(/\r\n/g, '\n').trim()
  return text.length >= 1 && text.length <= REPLY_MAX ? text : null
}

// ── A conversation's lines ──────────────────────────────────────────────

export type InboxLine = {
  id: string
  direction: 'in' | 'out'
  body: string
  at: string
  /** out: what Sol sent it as (a reminder, a reply…); in: null. */
  kind: string | null
  /** out: sent | delivered | failed | opted_out | queued. */
  status: string | null
  /** in: pictures that came with it (not kept). */
  media: number
  /** A text, or a WhatsApp message (rule 80). */
  channel: 'sms' | 'whatsapp'
}

/**
 * How a reply goes out (rule 80): on WhatsApp when the person's latest message
 * came on WhatsApp, the store's WhatsApp is connected and WhatsApp's 24-hour
 * window is open; otherwise as a text (`replyRule` decides whether at all).
 */
export function replyChannel(args: { lastInboundChannel: string | null; whatsappConnected: boolean; whatsappSessionOpen: boolean }): 'sms' | 'whatsapp' {
  return args.lastInboundChannel === 'whatsapp' && args.whatsappConnected && args.whatsappSessionOpen ? 'whatsapp' : 'sms'
}

/** Both sides in time order (oldest first); same moment = incoming first. */
export function mergeConversation(incoming: readonly InboxLine[], outgoing: readonly InboxLine[]): InboxLine[] {
  return [...incoming, ...outgoing].sort((a, b) => a.at.localeCompare(b.at) || (a.direction === b.direction ? 0 : a.direction === 'in' ? -1 : 1))
}

// ── Tabs: All / Texts / WhatsApp (Eddy, 2026-12-17) ──────────────────────
export const INBOX_TABS = ['all', 'sms', 'whatsapp'] as const
export type InboxTab = (typeof INBOX_TABS)[number]

/** ?c= from the address; anything else is All. */
export function inboxTabOf(raw: string | null | undefined): InboxTab {
  return raw === 'sms' || raw === 'whatsapp' ? raw : 'all'
}

/**
 * Which tabs a person may open (Eddy, 2026-12-18: WhatsApp is its own
 * permission). Texts = 'customers.text_inbox', WhatsApp = 'customers.whatsapp'.
 * Both: All / Texts / WhatsApp. Texts only: Texts (no WhatsApp line anywhere).
 * WhatsApp only: WhatsApp. Neither: none (the page is closed).
 */
export function inboxTabsFor(canTexts: boolean, canWhatsapp: boolean): InboxTab[] {
  if (canTexts && canWhatsapp) return ['all', 'sms', 'whatsapp']
  if (canTexts) return ['sms']
  if (canWhatsapp) return ['whatsapp']
  return []
}

/** The tab asked for when the person may open it, else their first. */
export function allowedTab(requested: InboxTab, tabs: readonly InboxTab[]): InboxTab {
  return tabs.includes(requested) ? requested : (tabs[0] ?? 'sms')
}

/** How a reply from a tab goes: All picks by the rule (rule 80), a channel tab only on it. */
export function replyViaOf(tab: InboxTab): 'auto' | 'sms' | 'whatsapp' {
  return tab === 'all' ? 'auto' : tab
}

/** A conversation is in a tab when the person wrote on that channel. */
export function inTab(channels: ReadonlySet<string> | undefined, tab: InboxTab): boolean {
  if (tab === 'all') return true
  return !!channels?.has(tab)
}

/** The lines a tab shows (All = every line). */
export function tabLines<T extends { channel: 'sms' | 'whatsapp' }>(lines: readonly T[], tab: InboxTab): T[] {
  return tab === 'all' ? [...lines] : lines.filter((l) => l.channel === tab)
}

/** The address of a conversation in a tab (All keeps the old short form). */
export function inboxHref(tab: InboxTab, key?: string | null): string {
  const q = new URLSearchParams()
  if (tab !== 'all') q.set('c', tab)
  if (key) q.set('n', key)
  const s = q.toString()
  return s ? `/messages?${s}` : '/messages'
}
