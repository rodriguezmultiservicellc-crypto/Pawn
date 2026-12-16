import 'server-only'

/**
 * The ONE way Sol calls a WooCommerce site (patches/0283, rule 73).
 *
 * The site address is typed by a shop owner, so every request goes through
 * the same guard as the website pings (rule 69, src/lib/storefront/safe-post.ts):
 * node's https with `guardedLookup`, which resolves the name once WHEN THE
 * CONNECTION IS MADE and refuses it if any address is private — no DNS
 * rebinding, no plain fetch. https only, no redirects (a 3xx is an error
 * that names where it pointed, so the owner can fix the address), no
 * connection reuse, a timeout on the whole request, the answer capped.
 *
 * Auth: HTTP Basic with the consumer key / secret. Some hosts strip the
 * Authorization header — WooCommerce then answers 401; the request is tried
 * once more with the key in the query string (allowed over HTTPS only).
 */

import { request } from 'node:https'
import { isIP } from 'node:net'
import { ADDRESS_REFUSED, LOOKUP_TIMEOUT, guardedLookup } from '@/lib/storefront/safe-post'
import { isPrivateAddress } from '@/lib/storefront/signing'
import { WOO_API_PREFIX, type WooCall, type WooMethod, type WooResponse } from './config'

export const WOO_TIMEOUT_MS = 20_000
const MAX_ANSWER_BYTES = 8 * 1024 * 1024

type Raw = { status: number | null; body: Buffer; headers: Record<string, string>; error: string | null }
const EMPTY = Buffer.alloc(0)

function once(
  url: URL,
  method: WooMethod,
  body: string | null,
  authHeader: string | null,
  opts: { accept: string; maxBytes: number } = { accept: 'application/json', maxBytes: MAX_ANSWER_BYTES },
): Promise<Raw> {
  return new Promise<Raw>((resolve) => {
    let settled = false
    const settle = (r: Raw) => {
      if (!settled) {
        settled = true
        resolve(r)
      }
    }
    if (url.protocol !== 'https:') return settle({ status: null, body: EMPTY, headers: {}, error: 'address_refused' })
    const bare = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(bare) && isPrivateAddress(bare)) return settle({ status: null, body: EMPTY, headers: {}, error: 'address_refused' })

    const signal = AbortSignal.timeout(WOO_TIMEOUT_MS)
    const headers: Record<string, string | number> = {
      Accept: opts.accept,
      'User-Agent': 'SolJewelrySuite/1',
    }
    if (authHeader) headers.Authorization = authHeader
    if (body !== null) {
      headers['Content-Type'] = 'application/json'
      headers['Content-Length'] = Buffer.byteLength(body, 'utf8')
    }
    let req: ReturnType<typeof request>
    try {
      req = request(url, { method, agent: false, lookup: guardedLookup(), signal, headers }, (res) => {
        const status = res.statusCode ?? 0
        const h: Record<string, string> = {}
        for (const [k, v] of Object.entries(res.headers)) {
          if (typeof v === 'string') h[k.toLowerCase()] = v
          else if (Array.isArray(v)) h[k.toLowerCase()] = v.join(', ')
        }
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (c: Buffer) => {
          size += c.length
          if (size > opts.maxBytes) {
            res.destroy()
            settle({ status, body: EMPTY, headers: h, error: 'answer_too_large' })
            return
          }
          chunks.push(c)
        })
        res.on('end', () => settle({ status, body: Buffer.concat(chunks), headers: h, error: null }))
        res.on('error', () => settle({ status, body: EMPTY, headers: h, error: signal.aborted ? 'timeout' : 'no_answer' }))
      })
    } catch {
      return settle({ status: null, body: EMPTY, headers: {}, error: 'no_answer' })
    }
    req.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === ADDRESS_REFUSED) return settle({ status: null, body: EMPTY, headers: {}, error: 'address_refused' })
      if (signal.aborted || err.code === LOOKUP_TIMEOUT) return settle({ status: null, body: EMPTY, headers: {}, error: 'timeout' })
      settle({ status: null, body: EMPTY, headers: {}, error: 'no_answer' })
    })
    req.end(body ?? undefined)
  })
}

function answer(raw: Raw): WooResponse {
  if (raw.status === null) return { ok: false, status: null, error: raw.error ?? 'no_answer', notFound: false, retryable: raw.error !== 'address_refused' }
  if (raw.error) return { ok: false, status: raw.status, error: raw.error, notFound: false, retryable: false }
  const s = raw.status
  if (s >= 300 && s < 400) {
    let where = ''
    try {
      where = raw.headers.location ? new URL(raw.headers.location).origin : ''
    } catch {
      where = ''
    }
    return { ok: false, status: s, error: where ? `redirect:${where}` : 'redirect', notFound: false, retryable: false }
  }
  let json: unknown = null
  const text = raw.body.toString('utf8')
  if (text) {
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
  }
  if (s >= 200 && s < 300) {
    if (text && json === null) return { ok: false, status: s, error: 'not_json', notFound: false, retryable: false }
    const tp = Number(raw.headers['x-wp-totalpages'])
    return { ok: true, status: s, json, totalPages: Number.isInteger(tp) && tp >= 0 ? tp : null }
  }
  const code =
    json && typeof json === 'object' && typeof (json as { code?: unknown }).code === 'string'
      ? String((json as { code: string }).code).slice(0, 120)
      : `http_${s}`
  return { ok: false, status: s, error: code, notFound: s === 404, retryable: s === 429 || s >= 500 }
}

export type WooCredentials = { siteUrl: string; key: string; secret: string }

/** A WooCall for one site (the adapter and the connect code use it). */
export function wooCaller(creds: WooCredentials): WooCall {
  const basic = `Basic ${Buffer.from(`${creds.key}:${creds.secret}`, 'utf8').toString('base64')}`
  return async (method, path, opts = {}) => {
    const build = (withKeyInQuery: boolean) => {
      const u = new URL(`${creds.siteUrl}${WOO_API_PREFIX}${path}`)
      for (const [k, v] of Object.entries(opts.query ?? {})) u.searchParams.set(k, String(v))
      if (withKeyInQuery) {
        u.searchParams.set('consumer_key', creds.key)
        u.searchParams.set('consumer_secret', creds.secret)
      }
      return u
    }
    const body = opts.body === undefined ? null : JSON.stringify(opts.body)
    const first = answer(await once(build(false), method, body, basic))
    // The host stripped the Authorization header: the key in the query instead (HTTPS only).
    if (!first.ok && first.status === 401) {
      return answer(await once(build(true), method, body, null))
    }
    return first
  }
}

/**
 * One product picture from the shop's OWN site, for "Import products"
 * (rule 73). The same guarded request as every call to the site (rule 69:
 * the address is the shop's, resolved and checked when the connection is
 * made, no redirects), no keys sent, capped at `maxBytes`. The caller has
 * already checked the host is the connected site's (`wooImageAllowed`).
 * null = no usable answer (the reason is logged, never shown).
 */
export async function fetchSitePicture(url: string, maxBytes: number): Promise<{ body: Uint8Array; contentType: string } | null> {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  const raw = await once(u, 'GET', null, null, { accept: 'image/jpeg, image/png, image/webp', maxBytes })
  if (raw.error || raw.status === null || raw.status < 200 || raw.status >= 300 || raw.body.byteLength === 0) {
    if (raw.error) console.warn('[woo.picture]', raw.error, raw.status)
    return null
  }
  return { body: new Uint8Array(raw.body), contentType: (raw.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() }
}
