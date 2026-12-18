/**
 * RingCentral phone system (patches/0324, rule 85) — the pure rules: what a
 * webhook notification means, and what the owner may paste. Tested in
 * events.test.ts. Modeled on Luna Azul's RC4 webhook (read only, built again
 * here — rule 17).
 */

/** Account-wide telephony sessions: every extension's calls, one subscription. */
export const TELEPHONY_EVENT_FILTER = '/restapi/v1.0/account/~/telephony/sessions'

/** What the database does with an event (phone_call_rc_event's p_step — change both). */
export type RcStep = 'ringing' | 'answered' | 'ended' | 'voicemail'

export type RcCallEvent = {
  session: string
  /** The STORE's view: a customer calling in = inbound. */
  direction: 'inbound' | 'outbound'
  from: string | null
  to: string | null
  step: RcStep
}

type RcParty = {
  direction?: unknown
  extensionId?: unknown
  from?: { phoneNumber?: unknown; extensionNumber?: unknown } | null
  to?: { phoneNumber?: unknown; extensionNumber?: unknown } | null
  status?: { code?: unknown } | null
}

/** RingCentral's party status code → the step. Hold, Parked… change nothing. */
export function rcStepOf(code: unknown): RcStep | null {
  switch (code) {
    case 'Setup':
    case 'Proceeding':
      return 'ringing'
    case 'Answered':
      return 'answered'
    case 'Disconnected':
      return 'ended'
    case 'VoiceMail':
      return 'voicemail'
    default:
      return null
  }
}

/**
 * The store's direction + the leg that describes the call. RingCentral stamps
 * each LEG's direction from that leg's side, and a session's first event often
 * carries the CALLER's leg (from = customer, to = the store, no extensionId,
 * direction 'Outbound'). So:
 *  1. a leg with an extensionId is one of the store's: its direction is the
 *     store's; an inbound one wins (some extension was receiving);
 *  2. only outside legs → the opposite of that leg's direction.
 */
export function resolveRcCall(parties: RcParty[]): { direction: 'inbound' | 'outbound'; party: RcParty } | null {
  const legs = parties
    .map((p) => ({ p, dir: typeof p?.direction === 'string' ? p.direction.toLowerCase() : '' }))
    .filter((l) => l.dir === 'inbound' || l.dir === 'outbound')
  if (legs.length === 0) return null
  const own = legs.filter((l) => l.p.extensionId != null && l.p.extensionId !== '')
  const ownIn = own.find((l) => l.dir === 'inbound')
  if (ownIn) return { direction: 'inbound', party: ownIn.p }
  if (own[0]) return { direction: own[0].dir as 'inbound' | 'outbound', party: own[0].p }
  const ext = legs[0]
  return { direction: ext.dir === 'outbound' ? 'inbound' : 'outbound', party: ext.p }
}

function numberOf(side: RcParty['from']): string | null {
  const v = side?.phoneNumber ?? side?.extensionNumber
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const s = String(v).trim()
  return s ? s.slice(0, 40) : null
}

/** A notification's body → the call event, or null when it is not one we record. */
export function parseRcNotification(payload: unknown): RcCallEvent | null {
  if (!payload || typeof payload !== 'object') return null
  const p = payload as { event?: unknown; body?: unknown }
  if (typeof p.event !== 'string' || !p.event.includes('/telephony/sessions')) return null
  const body = p.body as { telephonySessionId?: unknown; sessionId?: unknown; parties?: unknown } | null
  if (!body || typeof body !== 'object') return null
  const raw = body.telephonySessionId ?? body.sessionId
  const session = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : ''
  if (session.length < 4 || session.length > 120) return null
  const parties = Array.isArray(body.parties) ? (body.parties as RcParty[]) : []
  const call = resolveRcCall(parties)
  if (!call) return null
  const step = rcStepOf(call.party.status?.code)
  if (!step) return null
  return { session, direction: call.direction, from: numberOf(call.party.from), to: numberOf(call.party.to), step }
}

/** A secret pasted from RingCentral's portal: whitespace is never part of it (a wrapped JWT). */
export function compactSecret(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, '') : ''
}

/** The client id — the CHECK on tenants.ringcentral_client_id (change both). '' = none. */
export function cleanRcClientId(v: unknown): { ok: true; value: string | null } | { ok: false } {
  const s = compactSecret(v)
  if (!s) return { ok: true, value: null }
  return /^[A-Za-z0-9_-]{8,64}$/.test(s) ? { ok: true, value: s } : { ok: false }
}

/** A JWT credential has three base64url parts. */
export function looksLikeJwt(v: string): boolean {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v) && v.length <= 4000
}

/** Last 10 digits of a caller id: '+18132962693' and '(813) 296-2693' are the same caller. */
export function callerKey(raw: string): string | null {
  const d = raw.replace(/\D/g, '')
  return d.length >= 10 ? d.slice(-10) : null
}
