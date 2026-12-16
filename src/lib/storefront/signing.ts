/**
 * The pings Sol sends a shop's website (contract section 6; patches/0254).
 * Pure.
 *
 * Header `X-Sol-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of
 * "<t>.<raw body>" with the site's secret>`. The site rejects a stamp older
 * than 5 minutes. verifySignatureHeader is what the site does — kept here so
 * the format is tested from both ends.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { cleanDomainInput, normalizeHost } from '@/lib/store/custom-domain'

export const SIGNATURE_HEADER = 'X-Sol-Signature'
export const SIGNATURE_TOLERANCE_S = 300
export const WEBHOOK_URL_MAX = 500

export function signatureHeader(secret: string, rawBody: string, unixSeconds: number): string {
  const mac = createHmac('sha256', secret).update(`${unixSeconds}.${rawBody}`, 'utf8').digest('hex')
  return `t=${unixSeconds},v1=${mac}`
}

export function verifySignatureHeader(
  header: string,
  secret: string,
  rawBody: string,
  nowSeconds: number,
  toleranceS = SIGNATURE_TOLERANCE_S,
): boolean {
  const parts = header.split(',').map((p) => p.trim().split('='))
  const tRaw = parts.find(([k]) => k === 't')?.[1]
  if (!tRaw || !/^\d+$/.test(tRaw)) return false
  const t = Number(tRaw)
  if (!Number.isSafeInteger(t) || Math.abs(nowSeconds - t) > toleranceS) return false
  const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex'), 'utf8')
  return parts
    .filter(([k, v]) => k === 'v1' && typeof v === 'string')
    .some(([, v]) => {
      const got = Buffer.from(v, 'utf8')
      return got.length === expected.length && timingSafeEqual(got, expected)
    })
}

/**
 * 1 min, 5 min, 15 min, 1 h, 2 h, then every 4 h — until 24 h after the
 * ping's FIRST TRY (patches/0255), at most 7 days after the change.
 */
export const RETRY_SECONDS = [60, 300, 900, 3600, 7200, 14400] as const

/** `attempts` = tries made so far, the one that just failed included. */
export function nextRetrySeconds(attempts: number): number {
  const i = Math.min(Math.max(Math.floor(attempts) || 0, 1), RETRY_SECONDS.length) - 1
  return RETRY_SECONDS[i]
}

export type EventRow = { id: string; type: string; created_at: string; data: unknown }

/** The JSON a site receives. `id` is the outbox row's: the same on every retry (the site dedupes on it). */
export function eventEnvelope(e: EventRow) {
  return {
    id: `evt_${e.id.replace(/-/g, '')}`,
    type: e.type,
    created_at: new Date(e.created_at).toISOString(),
    data: e.data ?? {},
  }
}

/** The Vault kind of a site's signing secret (tenant_secrets is one row per tenant + kind). */
export function storefrontSecretKind(siteId: string): `storefront_webhook_secret:${string}` {
  return `storefront_webhook_secret:${siteId}`
}

export function newWebhookSecret(): string {
  return 'whsec_' + randomBytes(32).toString('base64url')
}

/** Sol's own Vercel project: its deployments are `pawn-….vercel.app` (pawn-three, previews, branches). */
export const SOL_VERCEL_PROJECT = 'pawn'

export type WebhookEnv = {
  appUrl?: string
  baseDomain?: string
  /** VERCEL_URL / VERCEL_BRANCH_URL / VERCEL_PROJECT_PRODUCTION_URL of the running deployment. */
  vercelHosts?: Array<string | undefined>
}

/**
 * Sol itself: the app's host, the base domain and its subdomains, and Sol's
 * own Vercel deployments. Any OTHER *.vercel.app host is a website's server
 * like any other (a site built on Vercel), so it is allowed.
 */
export function isSolHost(host: string, env: WebhookEnv): boolean {
  try {
    if (env.appUrl && new URL(env.appUrl).hostname.toLowerCase() === host) return true
  } catch {}
  const base = normalizeHost(env.baseDomain)
  if (base && (host === base || host.endsWith(`.${base}`))) return true
  if ((env.vercelHosts ?? []).some((h) => normalizeHost(h) === host)) return true
  if (host.endsWith('.vercel.app')) {
    const label = host.slice(0, -'.vercel.app'.length).split('.').pop() ?? ''
    if (label === SOL_VERCEL_PROJECT || label.startsWith(`${SOL_VERCEL_PROJECT}-`)) return true
  }
  return false
}

/**
 * A webhook address the owner typed: https, a public DNS name (never an IP
 * address, localhost, .local / .internal / .lan / .home, or Sol itself —
 * `isSolHost`; another *.vercel.app site is fine), no port, no user info,
 * no fragment, ≤ 500 characters. The host is lowercased. Null when refused.
 * patches/0254's CHECK on storefront_sites.webhook_url is the same rule.
 */
export function checkWebhookUrl(raw: string, env: WebhookEnv): string | null {
  const s = raw.trim()
  if (!s || s.length > WEBHOOK_URL_MAX || s.includes('#') || /\s/.test(s)) return null
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  const host = u.hostname.toLowerCase()
  if (cleanDomainInput(host) !== host) return null
  if (/\.(local|localhost|internal|lan|home|arpa)$/.test(host)) return null
  if (host === 'localhost' || host.endsWith('.localhost')) return null
  if (isSolHost(host, env)) return null
  const out = u.toString()
  return out.length <= WEBHOOK_URL_MAX ? out : null
}

/** A webhook address for the audit log: no query string (it may carry a key of the site's). */
export function webhookUrlForAudit(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return `${u.origin}${u.pathname}`
  } catch {
    return null
  }
}

function ipv4PrivateParts(a: number, b: number, c: number): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) || // 192.0.0.0/24 IETF, 192.0.2.0/24 documentation
    (a === 192 && b === 88 && c === 99) || // 6to4 relay
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) || // documentation
    (a === 203 && b === 0 && c === 113) || // documentation
    a >= 224
  )
}

function ipv4Private(ip: string): boolean {
  const [a, b, c] = ip.split('.').map(Number)
  return ipv4PrivateParts(a, b, c)
}

/** The 8 16-bit words of an IPv6 address (isIP(s) === 6), a trailing dotted IPv4 and a zone included. */
function ipv6Words(ip: string): number[] | null {
  let s = ip.toLowerCase().split('%')[0]
  const tail: number[] = []
  const dotted = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s)
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number)
    tail.push((a << 8) | b, (c << 8) | d)
    s = dotted[1].endsWith('::') ? dotted[1] : dotted[1].slice(0, -1)
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  let groups: string[]
  if (halves.length === 2) {
    const rest = halves[1] ? halves[1].split(':') : []
    const fill = 8 - tail.length - head.length - rest.length
    if (fill < 0) return null
    groups = [...head, ...Array<string>(fill).fill('0'), ...rest]
  } else {
    groups = head
  }
  const words = [...groups.map((g) => parseInt(g, 16)), ...tail]
  return words.length === 8 && words.every((w) => Number.isInteger(w) && w >= 0 && w <= 0xffff) ? words : null
}

/**
 * True for an address a webhook must never reach: loopback, private,
 * link-local (cloud metadata), carrier-grade NAT, documentation, multicast /
 * reserved, and the IPv6 equivalents. An IPv6 address that carries an IPv4
 * one (IPv4-mapped `::ffff:a.b.c.d`, IPv4-translated, IPv4-compatible
 * `::a.b.c.d`) is judged as that IPv4; the tunnels that can reach ANY IPv4
 * (NAT64 64:ff9b::/96 and 64:ff9b:1::/48, 6to4 2002::/16, Teredo 2001::/32)
 * are refused. The delivery checks every address the webhook's name
 * resolves to, when it connects (safe-post.ts).
 */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) return ipv4Private(ip)
  if (v !== 6) return true
  const w = ipv6Words(ip)
  if (!w) return true
  const v4 = () => ipv4PrivateParts(w[6] >> 8, w[6] & 0xff, w[7] >> 8)
  const zeros = (n: number) => w.slice(0, n).every((x) => x === 0)
  if (zeros(5) && w[5] === 0xffff) return v4() // ::ffff:a.b.c.d mapped
  if (zeros(4) && w[4] === 0xffff && w[5] === 0) return v4() // ::ffff:0:a.b.c.d translated
  if (zeros(6)) return v4() // ::a.b.c.d compatible (also :: and ::1)
  return (
    (w[0] === 0x64 && w[1] === 0xff9b) || // NAT64
    w[0] === 0x2002 || // 6to4
    (w[0] === 0x2001 && w[1] === 0) || // Teredo
    (w[0] === 0x2001 && w[1] === 0x0db8) || // documentation
    (w[0] === 0x0100 && w[1] === 0 && w[2] === 0 && w[3] === 0) || // discard
    (w[0] & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (w[0] & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (w[0] & 0xffc0) === 0xfec0 || // fec0::/10 old site-local
    (w[0] & 0xff00) === 0xff00 // ff00::/8 multicast
  )
}
