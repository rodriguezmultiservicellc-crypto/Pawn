/**
 * Retell AI webhooks (patches/0317; Eddy, 2026-12-18). Pure — tested in
 * retell.test.ts.
 *
 * X-Retell-Signature is `v=<unix ms>,d=<hex HMAC-SHA256(raw body + that
 * timestamp, the account's webhook API key)>` (docs.retellai.com, secure
 * webhook; the format Luna Azul's live webhook verifies — a plain body HMAC
 * fails every real delivery). Older than 5 minutes = refused (replay).
 *
 * Events: call_ended (the call is over) and call_analyzed (seconds later: the
 * post-call analysis). The agent's post-call analysis fields are
 * `caller_name`, `message`, `escalated` (and Retell's own call_summary).
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

export const SIGNATURE_MAX_AGE_MS = 5 * 60 * 1000

export function verifyRetellSignature(rawBody: string, apiKey: string, header: string, nowMs: number): boolean {
  const m = /^v=(\d+),d=([0-9a-fA-F]+)$/.exec(header.trim())
  if (!m || !apiKey) return false
  const ts = Number(m[1])
  if (!Number.isFinite(ts) || Math.abs(nowMs - ts) > SIGNATURE_MAX_AGE_MS) return false
  const expected = Buffer.from(createHmac('sha256', apiKey).update(rawBody + m[1]).digest('hex'), 'hex')
  const got = Buffer.from(m[2], 'hex')
  return expected.length === got.length && timingSafeEqual(expected, got)
}

/** Make a header the way Retell does (tests, and a manual check). */
export function retellSignatureFor(rawBody: string, apiKey: string, nowMs: number): string {
  return `v=${nowMs},d=${createHmac('sha256', apiKey).update(rawBody + String(nowMs)).digest('hex')}`
}

export type RetellCallRecord = {
  event: 'call_ended' | 'call_analyzed'
  callId: string
  agentId: string
  direction: 'inbound' | 'outbound'
  from: string | null
  to: string | null
  status: 'completed' | 'missed'
  startedAt: string
  endedAt: string | null
  durationS: number | null
  transcript: string | null
  summary: string | null
  callerName: string | null
  message: string | null
  escalated: boolean
  analyzed: boolean
}

const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const ms = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

/** A dial / connection failure is a missed call; anything the agent answered is completed. */
export function callStatus(disconnectionReason: unknown): 'completed' | 'missed' {
  const r = typeof disconnectionReason === 'string' ? disconnectionReason.toLowerCase() : ''
  return r.startsWith('dial_') || r.startsWith('error') || r === 'registered_call_timeout' ? 'missed' : 'completed'
}

/** The call a webhook is about, or null for any other event or a body without a call id / agent. */
export function parseRetellEvent(body: unknown, nowIso: string): RetellCallRecord | null {
  if (!body || typeof body !== 'object') return null
  const o = body as { event?: unknown; call?: Record<string, unknown> }
  if (o.event !== 'call_ended' && o.event !== 'call_analyzed') return null
  const c = o.call
  if (!c || typeof c !== 'object') return null
  const callId = text(c.call_id, 120)
  const agentId = text(c.agent_id, 100)
  if (!callId || !agentId) return null
  const start = ms(c.start_timestamp)
  const end = ms(c.end_timestamp)
  const durMs = ms(c.duration_ms)
  const analysis = (c.call_analysis && typeof c.call_analysis === 'object' ? c.call_analysis : {}) as Record<string, unknown>
  const custom = (analysis.custom_analysis_data && typeof analysis.custom_analysis_data === 'object' ? analysis.custom_analysis_data : {}) as Record<
    string,
    unknown
  >
  const summary = text(analysis.call_summary, 4000)
  return {
    event: o.event,
    callId,
    agentId,
    direction: typeof c.direction === 'string' && c.direction.toLowerCase() === 'outbound' ? 'outbound' : 'inbound',
    from: text(c.from_number, 40),
    to: text(c.to_number, 40),
    status: callStatus(c.disconnection_reason),
    startedAt: new Date(start ?? Date.parse(nowIso)).toISOString(),
    endedAt: end ? new Date(end).toISOString() : null,
    durationS: durMs != null ? Math.round(durMs / 1000) : start && end ? Math.max(0, Math.round((end - start) / 1000)) : null,
    transcript: text(c.transcript, 60000),
    summary,
    callerName: text(custom.caller_name, 200),
    // The message the agent took; Retell's summary stands in when the agent kept none.
    message: text(custom.message, 4000) ?? (o.event === 'call_analyzed' ? summary : null),
    escalated: custom.escalated === true || (typeof c.disconnection_reason === 'string' && c.disconnection_reason.toLowerCase() === 'call_transfer'),
    analyzed: o.event === 'call_analyzed',
  }
}

/** A typed phone number as E.164 ('' = null); false = not a number. Mirrors the CHECKs of 0317 / 0319. */
function phoneE164(typed: string | null | undefined): string | null | false {
  const digits = String(typed ?? '').replace(/[^0-9+]/g, '')
  if (!digits) return null
  const plain = digits.replace(/^\+/, '')
  const n = digits.startsWith('+') ? digits : plain.length === 10 ? `+1${plain}` : `+${plain}`
  return /^\+[1-9][0-9]{7,14}$/.test(n) ? n : false
}

/**
 * The store's agent / AI number / transfer number as typed on Admin, cleaned;
 * the rules mirror the CHECKs of patches/0317 and 0319 (the transfer number is
 * never the AI number — that would ring the AI again).
 */
export function cleanVoiceInput(input: { agentId: string; number: string; transferNumber?: string }):
  | { ok: true; agentId: string | null; number: string | null; transferNumber: string | null }
  | { ok: false; error: 'bad_agent' | 'bad_number' | 'bad_transfer' | 'transfer_is_ai' } {
  const agentId = String(input.agentId ?? '').trim()
  if (agentId && !/^[A-Za-z0-9_-]{6,100}$/.test(agentId)) return { ok: false, error: 'bad_agent' }
  const number = phoneE164(input.number)
  if (number === false) return { ok: false, error: 'bad_number' }
  const transferNumber = phoneE164(input.transferNumber)
  if (transferNumber === false) return { ok: false, error: 'bad_transfer' }
  if (transferNumber && transferNumber === number) return { ok: false, error: 'transfer_is_ai' }
  return { ok: true, agentId: agentId || null, number, transferNumber }
}
