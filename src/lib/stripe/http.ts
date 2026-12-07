/**
 * Stripe REST transport shared by every server-side Stripe module
 * (terminal.ts, payment-link.ts, saas.ts, connect.ts).
 *
 * We deliberately do not depend on the `stripe` npm SDK: the surface we
 * use is small, form-encoded, and this keeps the Node + Edge story simple.
 *
 *   - Platform calls: omit `accountId`.
 *   - Connected-account calls (Terminal, Checkout on a tenant's account):
 *     pass `accountId` and it goes out as the Stripe-Account header.
 *   - `idempotencyKey` is forwarded as Idempotency-Key for retry-safe POSTs.
 *   - `null` / `undefined` body values are skipped so callers can build
 *     bodies with optional fields without pruning them first.
 *
 * ENV: STRIPE_SECRET_KEY (platform secret key). Throws
 * 'stripe_secret_key_missing' when unset — surfaced by the action layer.
 */

import 'server-only'

export const STRIPE_API_BASE = 'https://api.stripe.com/v1'

/**
 * The ONE Stripe API version every call is written for — sent as
 * Stripe-Version on every request and set on every webhook endpoint we
 * create. Without it each account answers in its OWN default version: a new
 * account (Eddy's Jewelers, 2026-12-02) defaulted to endive and refused the
 * reader's `payment_method_types`, while older accounts still took it.
 * Upgrading = read Stripe's changelog from this version on, change the calls,
 * then bump this value AND set up the webhook endpoints again.
 */
export const STRIPE_API_VERSION = '2026-11-18.endive'
/** A Stripe call that has not answered by then throws (a TimeoutError), like
 *  any other failed call — it never holds a request open until the host
 *  kills it. */
const TIMEOUT_MS = 30_000

export type StripeFormValue = string | number | boolean | undefined | null
export type StripeFormBody = Record<string, StripeFormValue>

export function stripeSecretKey(): string {
  const k = process.env.STRIPE_SECRET_KEY
  if (!k) throw new Error('stripe_secret_key_missing')
  return k
}

export function encodeForm(body: StripeFormBody): string {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined || v === null) continue
    params.append(k, String(v))
  }
  return params.toString()
}

export async function stripeFetch<T>(
  path: string,
  init: {
    method: 'POST' | 'GET' | 'DELETE'
    body?: StripeFormBody
    /** Connected account to act on (Stripe-Account header). */
    accountId?: string
    /** Optional Idempotency-Key header for retry safety on POSTs. */
    idempotencyKey?: string
    /** A shop's OWN secret key (patches/0087 'own_key'); default = platform key. */
    apiKey?: string
  },
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${init.apiKey ?? stripeSecretKey()}`,
    'Content-Type': 'application/x-www-form-urlencoded',
    'Stripe-Version': STRIPE_API_VERSION,
  }
  if (init.accountId) headers['Stripe-Account'] = init.accountId
  if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey
  const res = await fetch(`${STRIPE_API_BASE}${path}`, {
    method: init.method,
    headers,
    body: init.body ? encodeForm(init.body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const json = (await res.json()) as unknown
  if (!res.ok) {
    const msg =
      (json as { error?: { message?: string } })?.error?.message ??
      `stripe_http_${res.status}`
    throw new Error(msg)
  }
  return json as T
}

export const STRIPE_FILES_BASE = 'https://files.stripe.com/v1'

/**
 * Upload a file to Stripe (POST files.stripe.com/v1/files) — the ONE
 * multipart call; every other call is stripeFetch. Same key / account /
 * version headers. No Content-Type set by hand: fetch adds the multipart
 * boundary itself.
 */
export async function stripeUploadFile<T>(init: {
  file: Blob
  filename: string
  /** Stripe's file purpose, e.g. 'terminal_reader_splashscreen'. */
  purpose: string
  /** Also make a public link (file.links.data[0].url) — for a preview. */
  withLink?: boolean
  accountId?: string
  apiKey?: string
}): Promise<T> {
  const form = new FormData()
  form.append('purpose', init.purpose)
  if (init.withLink) form.append('file_link_data[create]', 'true')
  form.append('file', init.file, init.filename)
  const headers: Record<string, string> = {
    Authorization: `Bearer ${init.apiKey ?? stripeSecretKey()}`,
    'Stripe-Version': STRIPE_API_VERSION,
  }
  if (init.accountId) headers['Stripe-Account'] = init.accountId
  const res = await fetch(`${STRIPE_FILES_BASE}/files`, {
    method: 'POST',
    headers,
    body: form,
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const json = (await res.json()) as unknown
  if (!res.ok) {
    const msg = (json as { error?: { message?: string } })?.error?.message ?? `stripe_http_${res.status}`
    throw new Error(msg)
  }
  return json as T
}
