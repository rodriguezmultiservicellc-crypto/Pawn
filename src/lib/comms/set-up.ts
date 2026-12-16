/**
 * Is the store's email / texting set up? ONE answer, used by the senders
 * (sendEmail, sendSms) before they call the service, and by screens that
 * want to say so before anyone presses Send (the Sales CRM's Contact card).
 * Pure — the browser may import it; the reads are in src/lib/email/send.ts
 * (`emailSetUp`) and src/lib/twilio/sms.ts (`textSetUp`).
 *
 * A store with nothing set up is not a refusal by the service: nothing was
 * sent. dispatchMessage answers it 'not_configured' (with the channel), and
 * screens say "not set up (Settings → Communications)" — never "the service
 * refused it".
 */

import type { MessageChannel } from '@/types/database-aliases'
import type { DispatchResult } from './dispatch'
import { resendKeyShape } from '@/lib/email/resend-key-shape'

/** What is missing, in the senders' own reason words. */
export type CredsProblem = 'missing_creds' | 'missing_from'

/**
 * Resend: an API key, and a From address. A saved value that is not a Resend
 * key (the key's NAME was pasted once — Eddy, 2026-12-15 — and every send
 * died inside the Authorization header) counts as no key: not set up.
 */
export function resendCredsProblem(c: { apiKey: string | null; fromEmail: string | null }): CredsProblem | null {
  if (!c.apiKey || !resendKeyShape(c.apiKey)) return 'missing_creds'
  if (!c.fromEmail) return 'missing_from'
  return null
}

/** Twilio SMS: the account SID + auth token, and a From number or a Messaging Service. */
export function smsCredsProblem(c: {
  accountSid: string | null
  authToken: string | null
  smsFrom: string | null
  messagingServiceSid: string | null
}): CredsProblem | null {
  if (!c.accountSid || !c.authToken) return 'missing_creds'
  if (!c.smsFrom && !c.messagingServiceSid) return 'missing_from'
  return null
}

/**
 * true = set up; false = not set up; null = NOT KNOWN — a read failed, so
 * what looks missing may only be unread (rule 53). A screen leaves the
 * channel usable on null: the send itself then says whether it is set up.
 */
export function setUpVerdict(problem: CredsProblem | null, readFailed: boolean): boolean | null {
  if (problem === null) return true
  return readFailed ? null : false
}

/**
 * What the senders write in message_log.error_text when the store has not
 * set the channel up — written from HERE (sendEmail, sendSms), so a screen
 * reading message_log later can say "not set up" instead of "refused"
 * (`loggedAsNotSetUp`). Never change a value: older rows carry it.
 */
export const NOT_SET_UP_LOG_TEXT = {
  resendKey: 'Resend API key not configured',
  resendFrom: 'Resend From email not configured',
  twilioCreds: 'Twilio account credentials not configured for this tenant',
  twilioFrom: 'Neither twilio_sms_from nor twilio_messaging_service_sid is set',
} as const

const NOT_SET_UP_TEXTS: ReadonlySet<string> = new Set(Object.values(NOT_SET_UP_LOG_TEXT))

/**
 * What a sender writes when the store's settings / Vault could not be READ
 * (rule 53): nothing was sent, but this is not "not set up" — a screen must
 * never tell the store to set up something that is set up. Never in
 * NOT_SET_UP_LOG_TEXT. Never change the value: older rows carry it.
 */
export const SETTINGS_READ_FAILED_LOG_TEXT = 'Settings could not be read; nothing was sent'

/**
 * Why a sender stops before calling the service, or null to go ahead.
 * A problem seen after a FAILED read is 'provider_error' with
 * SETTINGS_READ_FAILED_LOG_TEXT; after a good read, the "not set up" reason
 * with its NOT_SET_UP_LOG_TEXT (`texts`).
 */
export function credsFailure(
  problem: CredsProblem | null,
  readFailed: boolean,
  texts: Record<CredsProblem, string>,
): { reason: CredsProblem | 'provider_error'; logText: string } | null {
  if (problem === null) return null
  if (readFailed) return { reason: 'provider_error', logText: SETTINGS_READ_FAILED_LOG_TEXT }
  return { reason: problem, logText: texts[problem] }
}

/** A message_log row that failed because the store had not set the channel up (nothing was sent). */
export function loggedAsNotSetUp(errorText: string | null | undefined): boolean {
  return errorText != null && NOT_SET_UP_TEXTS.has(errorText)
}

/** A sender's failure reason that means "the store has not set this up". */
export function isNotConfigured(reason: string): boolean {
  return reason === 'missing_creds' || reason === 'missing_from'
}

/** The code screens translate for a channel that is not set up (WhatsApp is texting). */
export type NotSetUpCode = 'email_not_set_up' | 'text_not_set_up'
export function notSetUpCode(channel: MessageChannel): NotSetUpCode {
  return channel === 'email' ? 'email_not_set_up' : 'text_not_set_up'
}

type DispatchFailure = Extract<DispatchResult, { ok: false }>
export type DispatchErrorCode = Exclude<DispatchFailure['reason'], 'not_configured'> | NotSetUpCode

/**
 * The error code a screen shows for dispatchMessage's refusal: its reason,
 * except "not set up", which names the channel ('email_not_set_up' /
 * 'text_not_set_up' — keys of the screens' error lists).
 */
export function dispatchErrorCode(res: DispatchFailure): DispatchErrorCode {
  return res.reason === 'not_configured' ? notSetUpCode(res.channel) : res.reason
}
