/**
 * "Create my website" (T-4; Eddy, 2026-12-16; patches/0268-0269). Pure.
 *
 * Sol's own website builder is Tocoloro. The owner presses the button on
 * Settings → Online store → Websites; Sol makes the website (origin
 * 'builder', approved at creation) and its live token on the server, then
 * calls Tocoloro ONCE, server to server:
 *
 *   POST <TOCOLORO_API_URL>/api/sol/v1/sites
 *   Authorization: Bearer <that website's token>
 *   { "language": "en" | "es" }
 *
 * The token goes ONLY in that call: never shown, never logged, never in the
 * audit. This file holds the address, the website's first addresses and what
 * each answer means (`readBuildAnswer`); the call itself is builder-server.ts.
 */

/** Tocoloro's builder addresses are `<the shop's public slug>.<this>` (the contract's `url`). */
export const BUILDER_DOMAIN = 'soljewelrysuite.com'

/** The call may take up to a minute (Tocoloro makes the site and points DNS; usually ~10 s). */
export const BUILDER_TIMEOUT_MS = 60_000

/** A `sending` claim older than this is a call that died: another press may go. */
export const BUILDER_CLAIM_STALE_MS = 2 * 60_000

export type BuilderLanguage = 'en' | 'es'

export function builderLanguage(raw: unknown): BuilderLanguage {
  return raw === 'es' ? 'es' : 'en'
}

/** Tocoloro's API base: env TOCOLORO_API_URL (https only), default https://tocoloro.com. */
export function tocoloroApiBase(raw: string | undefined): string {
  const s = (raw ?? '').trim().replace(/\/+$/, '')
  if (!s) return 'https://tocoloro.com'
  let u: URL
  try {
    u = new URL(s)
  } catch {
    throw new Error('TOCOLORO_API_URL is not a URL')
  }
  if (u.protocol !== 'https:' || u.username || u.password) throw new Error('TOCOLORO_API_URL must be https')
  return s
}

const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

/**
 * The address the builder gives this shop (`<public slug>.soljewelrysuite.com`),
 * for the "Create my website" box to show. It is NOT written on the website:
 * a builder website starts with no addresses and the builder registers them
 * itself through PUT /site (patches/0270-0271). null = the slug cannot be a
 * web address.
 */
export function builderStartAddresses(
  slug: string | null | undefined,
): { name: string; hosts: string[]; orderPageTemplate: string } | null {
  const s = (slug ?? '').trim().toLowerCase()
  if (!LABEL_RE.test(s)) return null
  const host = `${s}.${BUILDER_DOMAIN}`
  return { name: host, hosts: [host], orderPageTemplate: `https://${host}/order/{token}` }
}

/** What the last call to the builder ended in (storefront_sites.builder_result — the CHECK of 0269). */
export const BUILD_RESULTS = [
  'sending',
  'created',
  'exists',
  'unauthorized',
  'site_suspended',
  'catalog_off',
  'invalid',
  'no_address',
  'rate_limited',
  'sol_unreachable',
  'failed',
  'unexpected',
  'no_answer',
] as const
export type BuildResult = (typeof BUILD_RESULTS)[number]
export type BuildError = Exclude<BuildResult, 'sending' | 'created' | 'exists'>

export function isBuildResult(v: unknown): v is BuildResult {
  return typeof v === 'string' && (BUILD_RESULTS as readonly string[]).includes(v)
}

/** The website exists on the builder. */
export function isBuilt(r: BuildResult | null): boolean {
  return r === 'created' || r === 'exists'
}

/**
 * One answer, read:
 * - `built`: 201 (created; `address` live | pending) or 200 (it already had
 *   the site). The token sent is the one it holds after a 201.
 * - `refused`: Tocoloro itself answered one of its documented errors — it
 *   kept nothing, so the token sent is not in use.
 * - `unknown`: no answer read (timeout, network), or one that is not in the
 *   contract (a gateway's page, a 2xx without an address…): the site may or
 *   may not exist — the token sent is kept.
 */
export type BuildAnswer =
  | { kind: 'built'; result: 'created' | 'exists'; url: string; address: 'live' | 'pending' | null }
  | { kind: 'refused'; result: BuildError }
  | { kind: 'unknown'; result: 'unexpected' | 'no_answer' }

/** status → the `error` codes Tocoloro documents for it (T-4 contract). */
const REFUSALS: Record<number, readonly BuildError[]> = {
  401: ['unauthorized'],
  403: ['site_suspended'],
  409: ['catalog_off'],
  422: ['invalid', 'no_address'],
  429: ['rate_limited'],
  500: ['failed'],
  502: ['sol_unreachable'],
}

/** https, no user info / port / '#', ≤ 300 characters (the CHECK of 0269). */
export function cleanBuilderUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  if (!s || s.length > 300 || /[#\s]/.test(s)) return null
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  if (!/^https:\/\/[a-z0-9.-]+(\/|$)/.test(s)) return null
  return s
}

export function readBuildAnswer(answer: { status: number; body: unknown } | null): BuildAnswer {
  if (!answer) return { kind: 'unknown', result: 'no_answer' }
  const body = (answer.body && typeof answer.body === 'object' ? answer.body : {}) as Record<string, unknown>
  if (answer.status === 201 || answer.status === 200) {
    const url = cleanBuilderUrl(body.url)
    if (!url) return { kind: 'unknown', result: 'unexpected' }
    if (answer.status === 201) {
      return { kind: 'built', result: 'created', url, address: body.address === 'pending' ? 'pending' : 'live' }
    }
    return { kind: 'built', result: 'exists', url, address: null }
  }
  const allowed = REFUSALS[answer.status]
  const code = typeof body.error === 'string' ? body.error : null
  if (allowed && code && (allowed as readonly string[]).includes(code)) {
    return { kind: 'refused', result: code as BuildError }
  }
  return { kind: 'unknown', result: 'unexpected' }
}

/**
 * May a call start now? `already_built` (201 / 200 on file: nothing to do),
 * `in_progress` (another press is waiting for the builder), else `ok`.
 */
export function buildStartVerdict(
  row: { builder_result: string | null; builder_result_at: string | null },
  now: Date,
): 'ok' | 'already_built' | 'in_progress' {
  const r = isBuildResult(row.builder_result) ? row.builder_result : null
  if (isBuilt(r)) return 'already_built'
  if (r === 'sending') {
    const at = row.builder_result_at ? Date.parse(row.builder_result_at) : NaN
    if (Number.isFinite(at) && now.getTime() - at < BUILDER_CLAIM_STALE_MS) return 'in_progress'
  }
  return 'ok'
}
