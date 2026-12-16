/**
 * The one way Sol POSTs to a website's webhook (patches/0254-0255): the
 * cron's pings and Settings' "Send a test".
 *
 * The address check happens WHEN THE CONNECTION IS MADE: node's https
 * request calls `guardedLookup`, which resolves the name once, refuses it
 * when ANY address is private (`isPrivateAddress`) and hands node only
 * addresses it checked. So a name that answers a public address to a first
 * lookup and a private one to the next (DNS rebinding) cannot slip through
 * — there is no second lookup. The lookup has its own timeout; the whole
 * request has one too. No redirects (https.request never follows them), no
 * connection reuse, the answer's body is never read.
 *
 * Node's https is used, not fetch: fetch's undici `Agent` (the other way to
 * hook the lookup) is not exported by Node and the `undici` package is not
 * a dependency of this app.
 */

import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from 'node:dns'
import { request } from 'node:https'
import { isIP, type LookupFunction } from 'node:net'
import { isPrivateAddress, SIGNATURE_HEADER, signatureHeader } from './signing'

export type PostResult = { ok: boolean; status: number | null; error: string | null }

export const POST_TIMEOUT_MS = 10_000
export const LOOKUP_TIMEOUT_MS = 5_000
/** Error codes of guardedLookup. */
export const ADDRESS_REFUSED = 'ESOL_ADDRESS_REFUSED'
export const LOOKUP_TIMEOUT = 'ESOL_LOOKUP_TIMEOUT'

/** Every address a name resolves to (node's resolver by default). */
export type ResolveAll = (
  host: string,
  callback: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void

const systemResolve: ResolveAll = (host, callback) => dnsLookup(host, { all: true, verbatim: true }, callback)

function codedError(message: string, code: string): NodeJS.ErrnoException {
  const e: NodeJS.ErrnoException = new Error(message)
  e.code = code
  return e
}

function familyOf(f: LookupOptions['family']): 0 | 4 | 6 {
  if (f === 4 || f === 'IPv4') return 4
  if (f === 6 || f === 'IPv6') return 6
  return 0
}

/**
 * A `lookup` for net / https: resolves once (at most `timeoutMs`), refuses
 * when any address is private, answers in the shape node asked for
 * (`all: true` = the list, else the first address).
 */
export function guardedLookup(resolve: ResolveAll = systemResolve, timeoutMs = LOOKUP_TIMEOUT_MS): LookupFunction {
  return (hostname, options, callback) => {
    const cb = callback as (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void
    let settled = false
    const finish = (err: NodeJS.ErrnoException | null, list: LookupAddress[] = []) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (err) return cb(err, options?.all ? [] : '', undefined)
      if (options?.all) return cb(null, list)
      cb(null, list[0].address, list[0].family)
    }
    const timer = setTimeout(() => finish(codedError(`lookup of ${hostname} timed out`, LOOKUP_TIMEOUT)), timeoutMs)
    try {
      resolve(hostname, (err, addresses) => {
        if (err) return finish(err)
        const all = Array.isArray(addresses) ? addresses : []
        if (all.length === 0) return finish(codedError(`no address for ${hostname}`, 'ENOTFOUND'))
        if (all.some((a) => isPrivateAddress(a.address))) {
          return finish(codedError(`${hostname} points at a private address`, ADDRESS_REFUSED))
        }
        const fam = familyOf(options?.family)
        const list = fam ? all.filter((a) => a.family === fam) : all
        if (list.length === 0) return finish(codedError(`no IPv${fam} address for ${hostname}`, 'ENOTFOUND'))
        finish(null, list)
      })
    } catch (err) {
      finish(err as NodeJS.ErrnoException)
    }
  }
}

/** One signed POST through `lookup` (guardedLookup() unless a test passes another). */
export function postSignedWith(
  url: string,
  secret: string,
  body: string,
  opts: { lookup?: LookupFunction; timeoutMs?: number; nowSeconds?: number } = {},
): Promise<PostResult> {
  return new Promise<PostResult>((resolveResult) => {
    let settled = false
    const settle = (r: PostResult) => {
      if (!settled) {
        settled = true
        resolveResult(r)
      }
    }
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return settle({ ok: false, status: null, error: 'address_refused' })
    }
    if (u.protocol !== 'https:') return settle({ ok: false, status: null, error: 'address_refused' })
    // A typed IP address never goes through a lookup: check it here.
    const bare = u.hostname.replace(/^\[|\]$/g, '')
    if (isIP(bare) && isPrivateAddress(bare)) return settle({ ok: false, status: null, error: 'address_refused' })

    const signal = AbortSignal.timeout(opts.timeoutMs ?? POST_TIMEOUT_MS)
    const nowS = opts.nowSeconds ?? Math.floor(Date.now() / 1000)
    let req: ReturnType<typeof request>
    try {
      req = request(
        u,
        {
          method: 'POST',
          agent: false,
          lookup: opts.lookup ?? guardedLookup(),
          signal,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body, 'utf8'),
            'User-Agent': 'SolStorefront/1',
            [SIGNATURE_HEADER]: signatureHeader(secret, body, nowS),
          },
        },
        (res) => {
          const status = res.statusCode ?? 0
          // The answer's body is never read.
          res.destroy()
          const ok = status >= 200 && status < 300
          settle({ ok, status, error: ok ? null : `http_${status}` })
        },
      )
    } catch {
      return settle({ ok: false, status: null, error: 'no_answer' })
    }
    req.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === ADDRESS_REFUSED) return settle({ ok: false, status: null, error: 'address_refused' })
      if (signal.aborted || err.code === LOOKUP_TIMEOUT) return settle({ ok: false, status: null, error: 'timeout' })
      settle({ ok: false, status: null, error: 'no_answer' })
    })
    req.end(body)
  })
}
