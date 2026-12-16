/**
 * Platform-level email sender. Uses the RESEND_API_KEY env var directly
 * instead of per-tenant Resend creds. Used for messages FROM RMS TO a
 * tenant (e.g. SaaS dunning), NOT tenant→customer messages.
 *
 * Logs to message_log against the recipient tenant so the operator can
 * audit what was sent. customer_id stays null because the recipient is a
 * staff user (tenant owner), not a customer record.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import type { MessageKind, MessageLogInsert } from '@/types/database-aliases'

const RESEND_API_BASE = 'https://api.resend.com'
/** No answer by then = a failed send in message_log, not a request left hanging. */
const TIMEOUT_MS = 15_000

export type SendPlatformEmailResult =
  | {
      ok: true
      messageLogId: string
      providerId: string
    }
  | {
      ok: false
      messageLogId: string | null
      reason:
        | 'missing_api_key'
        | 'missing_from'
        | 'rate_limited'
        | 'provider_error'
        | 'skipped_test'
      error: string | null
    }

export type SendPlatformEmailArgs = {
  /** Recipient's tenant — what the message_log row attaches to. */
  tenantId: string
  to: string
  subject: string
  html: string
  text: string
  kind: MessageKind
}

function platformResendCreds(): {
  apiKey: string | null
  fromEmail: string | null
  fromName: string | null
} {
  return {
    apiKey: process.env.RESEND_API_KEY ?? null,
    // Prefer a dedicated platform From address, fall back to a sane
    // default. The user must verify this domain in Resend before live
    // sends will succeed.
    fromEmail:
      process.env.RESEND_PLATFORM_FROM_EMAIL ??
      process.env.RESEND_FROM_EMAIL ??
      null,
    fromName: process.env.RESEND_PLATFORM_FROM_NAME ?? 'Sol Jewelry Suite',
  }
}

export async function sendPlatformEmail(
  args: SendPlatformEmailArgs,
): Promise<SendPlatformEmailResult> {
  const admin = createAdminClient()

  const queueInsert: MessageLogInsert = {
    tenant_id: args.tenantId,
    customer_id: null,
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
    console.error('[email.platform] log insert failed', logErr?.message)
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

  const creds = platformResendCreds()
  if (!creds.apiKey) {
    await markFailed(logRow.id, 'RESEND_API_KEY missing')
    return {
      ok: false,
      messageLogId: logRow.id,
      reason: 'missing_api_key',
      error: 'platform RESEND_API_KEY not set',
    }
  }
  if (!creds.fromEmail) {
    await markFailed(logRow.id, 'RESEND_PLATFORM_FROM_EMAIL missing')
    return {
      ok: false,
      messageLogId: logRow.id,
      reason: 'missing_from',
      error: 'platform From address not set',
    }
  }

  const sent = await postResend(creds, args)
  if (sent.rateLimited) {
    await markFailed(logRow.id, sent.error)
    return { ok: false, messageLogId: logRow.id, reason: 'rate_limited', error: sent.error }
  }
  const providerId = sent.id
  const providerError = sent.error

  if (providerId) {
    await markSent(logRow.id, providerId)
    return { ok: true, messageLogId: logRow.id, providerId }
  }

  await markFailed(logRow.id, providerError)
  return {
    ok: false,
    messageLogId: logRow.id,
    reason: 'provider_error',
    error: providerError,
  }
}

/** The one Resend call (from the platform account), for both senders below. */
async function postResend(
  creds: { apiKey: string | null; fromEmail: string | null; fromName: string | null },
  msg: { to: string; subject: string; html: string; text: string },
): Promise<{ id: string | null; error: string | null; rateLimited: boolean }> {
  const fromHeader = creds.fromName ? `${creds.fromName} <${creds.fromEmail}>` : (creds.fromEmail ?? '')
  try {
    const res = await fetch(`${RESEND_API_BASE}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${creds.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromHeader, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const json = (await res.json().catch(() => null)) as { id?: string; message?: string } | null
    if (res.status === 429) return { id: null, error: json?.message ?? 'rate limited', rateLimited: true }
    if (!res.ok) return { id: null, error: json?.message ?? `Resend HTTP ${res.status}`, rateLimited: false }
    if (json?.id) return { id: json.id, error: null, rateLimited: false }
    return { id: null, error: 'Resend response missing email ID', rateLimited: false }
  } catch (err) {
    return { id: null, error: err instanceof Error ? err.message : 'fetch_failed', rateLimited: false }
  }
}

/**
 * An email to Sol Jewelry Suite ITSELF (the operator), about no store — the daily
 * health alert (patches/0234). Not in message_log (that log is per store);
 * the caller records the outcome (health_runs.alerted).
 */
export async function sendOperatorEmail(msg: {
  to: string
  subject: string
  html: string
  text: string
}): Promise<{ ok: boolean; error: string | null }> {
  if (process.env.NODE_ENV === 'test') return { ok: false, error: 'skipped_test' }
  const creds = platformResendCreds()
  if (!creds.apiKey) return { ok: false, error: 'RESEND_API_KEY missing' }
  if (!creds.fromEmail) return { ok: false, error: 'RESEND_PLATFORM_FROM_EMAIL missing' }
  const sent = await postResend(creds, msg)
  return { ok: !!sent.id, error: sent.error }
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
  if (error) console.error('[email.platform] markSent failed', error.message)
}

async function markFailed(logId: string, errorText: string | null) {
  const admin = createAdminClient()
  const { error } = await admin
    .from('message_log')
    .update({ status: 'failed', error_text: errorText })
    .eq('id', logId)
  if (error) console.error('[email.platform] markFailed failed', error.message)
}
