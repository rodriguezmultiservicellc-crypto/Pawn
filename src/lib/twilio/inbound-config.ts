import 'server-only'

/**
 * Where Twilio sends a shop's INCOMING texts (two-way texting, patches/0296).
 * Checked against Twilio's docs on 2026-12-17:
 * - a number's webhook: IncomingPhoneNumbers (`sms_url` / `SmsUrl`,
 *   `SmsMethod`); ignored when the number has an `sms_application_sid`;
 * - a Messaging Service's: Services (`inbound_request_url` /
 *   `InboundRequestUrl`) — used for its numbers UNLESS the service has
 *   `use_inbound_webhook_on_number` true, then each number's own webhook.
 *
 * Sol changes ONE of them (the "target") and remembers what was there, so
 * switching two-way texting off puts it back. Nothing here decides who may
 * switch it on: the Settings action checks the owner first.
 */

const API = 'https://api.twilio.com/2010-04-01'
const MESSAGING = 'https://messaging.twilio.com/v1'
const TIMEOUT_MS = 15_000

export type TwilioLogin = { accountSid: string; authToken: string }

export type InboundTarget = {
  kind: 'number' | 'service'
  /** PN… of the number or MG… of the Messaging Service. */
  sid: string
  /** What it points at now (null = nothing). */
  currentUrl: string | null
}

export type InboundError =
  | 'no_number' // no From number saved, and the service leaves inbound to the numbers
  | 'number_not_found' // the saved number is not on this Twilio account
  | 'number_uses_app' // the number's texts go to a TwiML app: its SmsUrl would be ignored
  | 'twilio_refused' // wrong login, or Twilio said no
  | 'twilio_failed' // could not reach Twilio / unreadable answer

type Res<T> = { ok: true; value: T } | { ok: false; error: InboundError }

async function call(login: TwilioLogin, url: string, form?: URLSearchParams): Promise<Res<Record<string, unknown>>> {
  try {
    const basic = Buffer.from(`${login.accountSid}:${login.authToken}`).toString('base64')
    const res = await fetch(url, {
      method: form ? 'POST' : 'GET',
      headers: {
        Authorization: `Basic ${basic}`,
        ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: form?.toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (!res.ok) {
      console.error('[twilio.inbound] refused', res.status, typeof json?.message === 'string' ? json.message.slice(0, 200) : '')
      return { ok: false, error: 'twilio_refused' }
    }
    return json ? { ok: true, value: json } : { ok: false, error: 'twilio_failed' }
  } catch (e) {
    console.error('[twilio.inbound] call failed', e instanceof Error ? e.message : e)
    return { ok: false, error: 'twilio_failed' }
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)

/** Which webhook receives this shop's incoming texts, and what it points at now. */
export async function findInboundTarget(
  login: TwilioLogin,
  shop: { fromNumber: string | null; messagingServiceSid: string | null },
): Promise<Res<InboundTarget>> {
  if (shop.messagingServiceSid) {
    const svc = await call(login, `${MESSAGING}/Services/${encodeURIComponent(shop.messagingServiceSid)}`)
    if (!svc.ok) return svc
    if (svc.value.use_inbound_webhook_on_number !== true) {
      return { ok: true, value: { kind: 'service', sid: shop.messagingServiceSid, currentUrl: str(svc.value.inbound_request_url) } }
    }
  }
  const number = (shop.fromNumber ?? '').trim()
  if (!/^\+[1-9]\d{9,14}$/.test(number)) return { ok: false, error: 'no_number' }
  const list = await call(
    login,
    `${API}/Accounts/${encodeURIComponent(login.accountSid)}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(number)}`,
  )
  if (!list.ok) return list
  const rows = Array.isArray(list.value.incoming_phone_numbers)
    ? (list.value.incoming_phone_numbers as Array<Record<string, unknown>>)
    : []
  const row = rows.find((r) => r.phone_number === number)
  const sid = str(row?.sid)
  if (!row || !sid) return { ok: false, error: 'number_not_found' }
  if (str(row.sms_application_sid)) return { ok: false, error: 'number_uses_app' }
  return { ok: true, value: { kind: 'number', sid, currentUrl: str(row.sms_url) } }
}

/** Point the target at `url` ('' = nothing). */
export async function setInboundUrl(
  login: TwilioLogin,
  target: { kind: 'number' | 'service'; sid: string },
  url: string,
): Promise<Res<true>> {
  const form = new URLSearchParams()
  let endpoint: string
  if (target.kind === 'service') {
    form.set('InboundRequestUrl', url)
    form.set('InboundMethod', 'POST')
    endpoint = `${MESSAGING}/Services/${encodeURIComponent(target.sid)}`
  } else {
    form.set('SmsUrl', url)
    form.set('SmsMethod', 'POST')
    endpoint = `${API}/Accounts/${encodeURIComponent(login.accountSid)}/IncomingPhoneNumbers/${encodeURIComponent(target.sid)}.json`
  }
  const r = await call(login, endpoint, form)
  return r.ok ? { ok: true, value: true } : r
}

/** The address Twilio must call for a shop — and the exact string its signature is checked against. */
export function inboundWebhookUrl(tenantId: string): string | null {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/$/, '')
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(base) || base.includes('localhost')) return null
  return `${base}/api/twilio/inbound/${tenantId}`
}
