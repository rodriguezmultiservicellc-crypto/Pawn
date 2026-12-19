import 'server-only'

/**
 * The calls to Meta's Graph API (social posting, rule 91). Never throws;
 * never logs a URL (the code exchange carries the app secret) or a token. The
 * token goes in the Authorization header, never in the address.
 */

import { graphFailure, type GraphFailure } from './oauth'

const TIMEOUT_MS = 20_000

export type GraphResult = { ok: true; json: unknown } | { ok: false; failure: GraphFailure; code: number | null; subcode: number | null; text: string | null }

function read(status: number, json: unknown, okStatus: boolean): GraphResult {
  if (okStatus && json && typeof json === 'object' && !('error' in (json as object))) return { ok: true, json }
  const err = (json as { error?: { code?: unknown; error_subcode?: unknown; message?: unknown } } | null)?.error
  return {
    ok: false,
    failure: okStatus && !err ? 'transient' : graphFailure(status, json),
    code: typeof err?.code === 'number' ? err.code : null,
    subcode: typeof err?.error_subcode === 'number' ? err.error_subcode : null,
    // Meta's own words: for the server log and the queue's "why", never shown raw to a clerk.
    text: typeof err?.message === 'string' ? err.message.slice(0, 300) : null,
  }
}

async function call(url: string, init: RequestInit): Promise<GraphResult> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error', cache: 'no-store' })
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      json = null
    }
    return read(res.status, json, res.ok)
  } catch {
    return { ok: false, failure: 'transient', code: null, subcode: null, text: null }
  }
}

export function metaGet(url: string, token?: string): Promise<GraphResult> {
  return call(url, { method: 'GET', headers: token ? { Authorization: `Bearer ${token}` } : {} })
}

/** A form POST (how the publishing endpoints take their parameters). */
export function metaPost(url: string, params: Record<string, string>, token: string): Promise<GraphResult> {
  return call(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  })
}
