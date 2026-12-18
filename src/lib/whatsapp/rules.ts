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
