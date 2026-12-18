/**
 * WhatsApp through Kapso — the rules (rule 80, patches/0302). Pure:
 * rules.test.ts. The Kapso calls are ./kapso-client.ts, the store's
 * connection ./connection-server.ts, the sends ./send-server.ts, the webhook
 * /api/webhooks/kapso/<tenant id>.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import type { MessageChannel } from '@/types/database-aliases'

/** Meta's "this number cannot receive WhatsApp messages" (it has no WhatsApp). */
export const WA_UNDELIVERABLE_CODES: ReadonlySet<number> = new Set([131026])
/** How long a number WhatsApp could not reach goes straight to a text. */
export const UNREACHABLE_DAYS = 30
/** WhatsApp allows free text only this long after the customer last wrote. */
export const SESSION_HOURS = 24

/**
 * The address WhatsApp uses: E.164 digits WITHOUT the '+'. '' = not usable.
 * A 10-digit number is a US number (+1), like the text inbox (`sendableNumber`).
 */
export function whatsappAddress(phone: string | null | undefined): string {
  const raw = (phone ?? '').trim()
  const digits = raw.replace(/\D/g, '')
  if (raw.startsWith('+')) return /^[1-9]\d{9,14}$/.test(digits) ? digits : ''
  if (digits.length === 10) return `1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return digits
  return ''
}

/**
 * Does a text-channel message go out on WhatsApp? Only when the store's
 * WhatsApp is connected, and either the customer prefers WhatsApp (or the
 * clerk picked it), or the store sends WhatsApp first to customers who prefer
 * texts. Consent was already decided by `chooseChannel` (a WhatsApp message is
 * a text: rule 39). Email stays email.
 */
export function goesOnWhatsapp(args: {
  channel: MessageChannel
  connected: boolean
  whatsappFirst: boolean
}): boolean {
  if (!args.connected) return false
  if (args.channel === 'whatsapp') return true
  return args.channel === 'sms' && args.whatsappFirst
}

/** Kapso's webhook signature: hex HMAC-SHA256 of the RAW body with the store's secret (header X-Webhook-Signature). */
export function validKapsoSignature(raw: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false
  const want = Buffer.from(createHmac('sha256', secret).update(raw, 'utf8').digest('hex'), 'utf8')
  const got = Buffer.from(header.trim().toLowerCase(), 'utf8')
  return want.length === got.length && timingSafeEqual(want, got)
}

/** Inside the 24 hours after the customer's last WhatsApp message (free text allowed). */
export function sessionOpen(lastInboundAt: string | null, now: string): boolean {
  if (!lastInboundAt) return false
  const age = Date.parse(now) - Date.parse(lastInboundAt)
  return Number.isFinite(age) && age >= 0 && age <= SESSION_HOURS * 3_600_000
}

/** A setup link's phone_number_id from the redirect: digits only, else null. */
export function cleanPhoneNumberId(raw: string | null): string | null {
  const v = (raw ?? '').trim()
  return /^\d{5,30}$/.test(v) ? v : null
}

/**
 * The number a setup just connected, when Kapso's redirect did not say which:
 * the store's Kapso customer may also hold the number it used BEFORE (a
 * store that moved to another number). One number = that one; otherwise the
 * one that is not the previous number, only when exactly one is left — never
 * a guess between several.
 */
export function pickConnectedNumber<T extends { phone_number_id: string }>(
  numbers: ReadonlyArray<T>,
  previousId: string | null,
): { number: T } | { error: 'no_number' | 'several_numbers' } {
  if (numbers.length === 0) return { error: 'no_number' }
  if (numbers.length === 1) return { number: numbers[0] }
  const fresh = numbers.filter((n) => n.phone_number_id !== previousId)
  if (fresh.length === 1) return { number: fresh[0] }
  return { error: 'several_numbers' }
}

// ── The WhatsApp business profile (what a customer sees on the store's chat) ──
// Meta's limits (developers.facebook.com/docs/whatsapp/cloud-api/reference/business-profiles,
// Kapso's BusinessProfileUpdate): about 1–139, address ≤ 256, description ≤ 512,
// email ≤ 128, at most 2 websites (http/https, ≤ 256), vertical from the list.

export const BUSINESS_VERTICALS = [
  'RETAIL', 'APPAREL', 'BEAUTY', 'FINANCE', 'PROF_SERVICES', 'OTHER', 'ALCOHOL', 'AUTO', 'EDU', 'ENTERTAIN',
  'EVENT_PLAN', 'GOVT', 'GROCERY', 'HEALTH', 'HOTEL', 'NONPROFIT', 'ONLINE_GAMBLING', 'OTC_DRUGS',
  'PHYSICAL_GAMBLING', 'RESTAURANT', 'TRAVEL',
] as const
export type BusinessVertical = (typeof BUSINESS_VERTICALS)[number]

export const PROFILE_LIMITS = { about: 139, address: 256, description: 512, email: 128, website: 256, websites: 2 } as const

export type BusinessProfile = {
  about: string
  description: string
  address: string
  email: string
  websites: string[]
  vertical: BusinessVertical | ''
}
export type BusinessProfileField = 'about' | 'description' | 'address' | 'email' | 'websites' | 'vertical'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** The profile as typed → what may go to Meta, or the first field that may not. */
export function cleanBusinessProfile(raw: unknown): { ok: true; value: BusinessProfile } | { ok: false; field: BusinessProfileField } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const about = str(r.about)
  const description = str(r.description)
  const address = str(r.address)
  const email = str(r.email)
  const vertical = str(r.vertical)
  const websites = (Array.isArray(r.websites) ? r.websites : []).map(str).filter(Boolean)
  if (about.length > PROFILE_LIMITS.about) return { ok: false, field: 'about' }
  if (description.length > PROFILE_LIMITS.description) return { ok: false, field: 'description' }
  if (address.length > PROFILE_LIMITS.address) return { ok: false, field: 'address' }
  if (email && (email.length > PROFILE_LIMITS.email || !EMAIL.test(email))) return { ok: false, field: 'email' }
  if (websites.length > PROFILE_LIMITS.websites) return { ok: false, field: 'websites' }
  for (const w of websites) {
    let u: URL
    try {
      u = new URL(w)
    } catch {
      return { ok: false, field: 'websites' }
    }
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || w.length > PROFILE_LIMITS.website) return { ok: false, field: 'websites' }
  }
  if (vertical && !(BUSINESS_VERTICALS as readonly string[]).includes(vertical)) return { ok: false, field: 'vertical' }
  return { ok: true, value: { about, description, address, email, websites, vertical: vertical as BusinessVertical | '' } }
}

/**
 * The body Meta takes. A blank field is LEFT OUT (Meta refuses an empty
 * "about"; a blank box means "not set here", never "wipe it at Meta").
 */
export function businessProfileBody(p: BusinessProfile): Record<string, unknown> {
  const body: Record<string, unknown> = { messaging_product: 'whatsapp' }
  if (p.about) body.about = p.about
  if (p.description) body.description = p.description
  if (p.address) body.address = p.address
  if (p.email) body.email = p.email
  if (p.websites.length) body.websites = p.websites
  if (p.vertical) body.vertical = p.vertical
  return body
}

/** Fill the boxes Meta has empty from the store's own details in Sol. */
export function profileWithStoreDefaults(
  meta: Partial<BusinessProfile>,
  store: { address: string; email: string; website: string },
): { profile: BusinessProfile; filled: BusinessProfileField[] } {
  const filled: BusinessProfileField[] = []
  const pick = <K extends 'address' | 'email'>(k: K, fallback: string) => {
    const v = (meta[k] ?? '').trim()
    if (v) return v
    if (fallback) filled.push(k)
    return fallback
  }
  const site = store.website ? (/^https?:\/\//i.test(store.website) ? store.website : `https://${store.website}`) : ''
  const websites = meta.websites?.length ? meta.websites : site ? [site] : []
  if (!meta.websites?.length && site) filled.push('websites')
  const vertical = (meta.vertical as BusinessVertical | '' | undefined) || 'RETAIL'
  if (!meta.vertical) filled.push('vertical')
  return {
    profile: {
      about: (meta.about ?? '').trim(),
      description: (meta.description ?? '').trim(),
      address: pick('address', store.address.slice(0, PROFILE_LIMITS.address)),
      email: pick('email', store.email),
      websites,
      vertical,
    },
    filled,
  }
}
