/**
 * Resend email — per-tenant API key + From address.
 *
 * Resend's REST API is straightforward: POST /emails with {from, to, subject,
 * html, text}. We don't pull in the SDK to keep the bundle light and to
 * avoid the SDK's runtime-only dependencies.
 *
 * Behavior contract mirrors twilio/sms.ts: insert message_log queued first,
 * call provider, update to sent/failed. Never throw. `uncertain: true` on a
 * failure = the request went and no answer was read (the timeout, a dropped
 * connection, a 2xx without an email id): the email may have gone. The reason
 * stays 'provider_error' and message_log still says 'failed'.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret } from '@/lib/secrets/vault'
import { NOT_SET_UP_LOG_TEXT, credsFailure, resendCredsProblem, setUpVerdict } from '@/lib/comms/set-up'
import { brandEmailHtml } from './brand-shell'
import { loadEmailBrand } from './brand-server'
import { resendEmailPayload, type EmailAttachment } from './resend-payload'
import type {
  MessageKind,
  MessageLogInsert,
  SettingsCommsColumns,
} from '@/types/database-aliases'

const RESEND_API_BASE = 'https://api.resend.com'
/** No answer by then = a failed send in message_log, not a request left hanging. */
const TIMEOUT_MS = 15_000

export type SendEmailResult =
  | {
      ok: true
      messageLogId: string
      providerId: string
    }
  | {
      ok: false
      messageLogId: string | null
      reason:
        | 'missing_creds'
        | 'missing_from'
        | 'rate_limited'
        | 'provider_error'
        | 'skipped_test'
      error: string | null
      /** The request went and no answer was read: it may have been delivered. Never set on a refusal. */
      uncertain?: boolean
    }

export type SendEmailArgs = {
  tenantId: string
  to: string
  subject: string
  /**
   * The message itself. It goes out inside the shop's own header and footer
   * (logo, colour, address — ./brand-shell.ts), added HERE and nowhere else.
   */
  html: string
  text: string
  kind: MessageKind
  /** true = `html` is a design the shop made itself (a campaign): sent as it is. */
  rawHtml?: boolean
  /**
   * Files sent with the email (./resend-payload.ts). One with a contentId is an
   * inline image the HTML shows with `<img src="cid:…">` (the pickup QR).
   */
  attachments?: readonly EmailAttachment[]
  /** The language the message is written in — the shell's `lang` (default English). */
  language?: 'en' | 'es'
  customerId?: string | null
  relatedLoanId?: string | null
  relatedRepairTicketId?: string | null
  relatedLayawayId?: string | null
}

export async function sendEmail(args: SendEmailArgs): Promise<SendEmailResult> {
  const admin = createAdminClient()

  // Always log against the rendered text body — keeps message_log readable.
  const queueInsert: MessageLogInsert = {
    tenant_id: args.tenantId,
    customer_id: args.customerId ?? null,
    related_loan_id: args.relatedLoanId ?? null,
    related_repair_ticket_id: args.relatedRepairTicketId ?? null,
    related_layaway_id: args.relatedLayawayId ?? null,
    channel: 'email',
    kind: args.kind,
    status: 'queued',
    to_address: args.to,
    body_rendered: `Subject: ${args.subject}\n\n${args.text}`,
  }

  const { data: logRow, error: logErr } = await admin
    .from('message_log')
    .insert(queueInsert)
    .select('id')
    .single()

  if (logErr || !logRow?.id) {
    console.error('[email.resend] failed to insert queued log row', logErr?.message)
    return {
      ok: false,
      messageLogId: null,
      reason: 'provider_error',
      error: logErr?.message ?? 'message_log insert failed',
    }
  }

  if (process.env.NODE_ENV === 'test') {
    return {
      ok: false,
      messageLogId: logRow.id,
      reason: 'skipped_test',
      error: null,
    }
  }

  const { creds, readFailed } = await readResendCreds(args.tenantId)
  // The same test `emailSetUp` answers screens with (src/lib/comms/set-up.ts).
  const problem = resendCredsProblem(creds)
  // A failed read is not "not set up" (rule 53): logged as a read failure.
  const failure = credsFailure(problem, readFailed, {
    missing_creds: NOT_SET_UP_LOG_TEXT.resendKey,
    missing_from: NOT_SET_UP_LOG_TEXT.resendFrom,
  })
  if (failure?.reason === 'provider_error') {
    await markFailed(logRow.id, failure.reason, failure.logText)
    return { ok: false, messageLogId: logRow.id, reason: 'provider_error', error: failure.logText }
  }
  if (problem === 'missing_creds' || !creds.apiKey) {
    await markFailed(logRow.id, 'missing_creds', NOT_SET_UP_LOG_TEXT.resendKey)
    return {
      ok: false,
      messageLogId: logRow.id,
      reason: 'missing_creds',
      error: 'Resend not configured',
    }
  }
  if (problem === 'missing_from' || !creds.fromEmail) {
    await markFailed(logRow.id, 'missing_from', NOT_SET_UP_LOG_TEXT.resendFrom)
    return {
      ok: false,
      messageLogId: logRow.id,
      reason: 'missing_from',
      error: 'Email From not configured',
    }
  }
  const fromHeader = creds.fromName
    ? `${creds.fromName} <${creds.fromEmail}>`
    : creds.fromEmail

  // The shop's look around the message. No brand read = the plain message.
  const brand = args.rawHtml ? null : await loadEmailBrand(args.tenantId)
  const html = brand ? brandEmailHtml(args.html, brand, args.language ?? 'en') : args.html

  let providerId: string | null = null
  let providerError: string | null = null
  /** The request went and Resend's answer was not read: nobody knows whether the email did. */
  let uncertain = false
  try {
    const res = await fetch(`${RESEND_API_BASE}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        resendEmailPayload({
          from: fromHeader,
          to: args.to,
          subject: args.subject,
          html,
          text: args.text,
          attachments: args.attachments,
        }),
      ),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    const json = (await res.json().catch(() => null)) as
      | { id?: string; message?: string; name?: string }
      | null

    if (res.status === 429) {
      await markFailed(logRow.id, 'rate_limited', json?.message ?? 'Resend rate limited')
      return {
        ok: false,
        messageLogId: logRow.id,
        reason: 'rate_limited',
        error: json?.message ?? 'rate limited',
      }
    }
    if (!res.ok) {
      providerError = json?.message ?? `Resend HTTP ${res.status}`
      // A 5xx is the service (or a gateway in front of it) failing, not a
      // refusal: the email may have been taken before it failed.
      if (res.status >= 500) uncertain = true
    } else if (json?.id) {
      providerId = json.id
    } else {
      // Resend said yes and its answer could not be read.
      providerError = 'Resend response missing email ID'
      uncertain = true
    }
  } catch (err) {
    // The timeout, or the connection dropped: the request may have arrived.
    providerError = err instanceof Error ? err.message : 'Resend fetch failed'
    uncertain = true
  }

  if (providerId) {
    await markSent(logRow.id, providerId)
    return { ok: true, messageLogId: logRow.id, providerId }
  }
  await markFailed(logRow.id, 'provider_error', providerError)
  return {
    ok: false,
    messageLogId: logRow.id,
    reason: 'provider_error',
    error: providerError,
    ...(uncertain ? { uncertain: true } : {}),
  }
}

type ResendCreds = {
  apiKey: string | null
  fromEmail: string | null
  fromName: string | null
}

export async function resolveResendCreds(tenantId: string): Promise<ResendCreds> {
  return (await readResendCreds(tenantId)).creds
}

/** The store's Resend login, and whether any part of it could not be read. */
async function readResendCreds(tenantId: string): Promise<{ creds: ResendCreds; readFailed: boolean }> {
  const admin = createAdminClient()
  const [{ data, error }, secret] = await Promise.all([
    admin
      .from('settings')
      .select('email_from, resend_from_email, resend_from_name')
      .eq('tenant_id', tenantId)
      .maybeSingle<SettingsCommsColumns>(),
    readTenantSecret(tenantId, 'resend_api_key'),
  ])
  if (error) console.error('[email.resend] settings not read', error.message)

  const row = data ?? null
  return {
    creds: {
      apiKey: secret.ok ? secret.value : null,
      fromEmail: row?.resend_from_email ?? row?.email_from ?? null,
      fromName: row?.resend_from_name ?? null,
    },
    readFailed: !!error || !secret.ok,
  }
}

/**
 * Is email set up for this store? true / false, or null when it could not
 * be read (a screen then leaves Email usable; the send says whether it is
 * set up). The SAME test as sendEmail's.
 */
export async function emailSetUp(tenantId: string): Promise<boolean | null> {
  const { creds, readFailed } = await readResendCreds(tenantId)
  return setUpVerdict(resendCredsProblem(creds), readFailed)
}

async function markSent(logId: string, providerId: string) {
  const admin = createAdminClient()
  const { error } = await admin
    .from('message_log')
    .update({
      status: 'sent',
      provider_id: providerId,
      sent_at: new Date().toISOString(),
    })
    .eq('id', logId)
  if (error) console.error('[email.resend] markSent failed', error.message)
}

async function markFailed(logId: string, _reason: string, errorText: string | null) {
  const admin = createAdminClient()
  const { error } = await admin
    .from('message_log')
    .update({
      status: 'failed',
      error_text: errorText,
    })
    .eq('id', logId)
  if (error) console.error('[email.resend] markFailed failed', error.message)
}
