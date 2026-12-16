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
import { cleanDomainInput, isAppHost } from '@/lib/store/custom-domain'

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

/** 1 min, 5 min, 15 min, 1 h, 2 h, then every 4 h — until 24 h after the ping was made. */
export const RETRY_SECONDS = [60, 300, 900, 3600, 7200, 14400] as const

/** `attempts` = tries made so far (the claim counts the one that just failed). */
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

/**
 * A webhook address the owner typed: https, a public DNS name (the host rule
 * of the site's own web addresses — never an IP address, localhost,
 * .local / .internal / .lan / .home, or Sol itself), no port, no user info,
 * no fragment, ≤ 500 characters. The host is lowercased. Null when refused.
 * patches/0254's CHECK on storefront_sites.webhook_url is the same rule.
 */
export function checkWebhookUrl(raw: string, env: { appUrl?: string; baseDomain?: string }): string | null {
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
  if (isAppHost(host, env)) return null
  const out = u.toString()
  return out.length <= WEBHOOK_URL_MAX ? out : null
}

function ipv4Private(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number)
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  )
}

/**
 * True for an address a webhook must never reach: loopback, private,
 * link-local (cloud metadata), carrier-grade NAT, multicast / reserved, and
 * the IPv6 equivalents (an IPv4-mapped address is judged as IPv4). The
 * delivery checks every address the webhook's name resolves to.
 */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) return ipv4Private(ip)
  if (v !== 6) return true
  const s = ip.toLowerCase()
  const mapped = /^(?:0{0,4}:){0,4}:?(?:0{0,4}:)?ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s)
  if (mapped) return ipv4Private(mapped[1])
  if (s === '::' || s === '::1') return true
  const first = parseInt(s.split(':')[0] || '0', 16)
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (first & 0xff00) === 0xff00 || // ff00::/8 multicast
    s.startsWith('64:ff9b:') // NAT64 — could reach any IPv4
  )
}
