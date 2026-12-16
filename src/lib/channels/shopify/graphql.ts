/**
 * The ONE way Sol talks to Shopify's GraphQL Admin API (rule 73, patches/0276):
 * POST https://{shop}/admin/api/{SHOPIFY_API_VERSION}/graphql.json with the
 * offline token in `X-Shopify-Access-Token` (shopify.dev: "Send the access
 * token in the X-Shopify-Access-Token header on every GraphQL Admin API
 * request"). The `fetch` is passed in — tests mock it.
 *
 * Every answer is sorted into ok / refused / worth trying again:
 * - no answer, 429, 5xx, a THROTTLED error → retryable;
 * - 401 → the token is not accepted (unauthorized: refresh / connect again);
 * - 403 → refused (a missing scope, or the app's IP allowlist);
 * - GraphQL `errors` → refused (a query Shopify does not take).
 * userErrors are the caller's to read (they are inside `data`).
 */

import { isShopDomain, SHOPIFY_API_VERSION } from './config'
import type { FetchLike } from './oauth'

export type GqlResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; retryable: boolean; unauthorized?: boolean }

const GQL_TIMEOUT_MS = 20_000

export function graphqlUrl(shop: string): string {
  return `https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`
}

export async function shopifyGraphql<T>(
  fetchFn: FetchLike,
  shop: string,
  token: string,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<GqlResult<T>> {
  if (!isShopDomain(shop)) return { ok: false, error: 'bad_shop', retryable: false }
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), GQL_TIMEOUT_MS)
  let status: number
  let text: string
  try {
    const res = await fetchFn(graphqlUrl(shop), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Shopify-Access-Token': token,
      },
      body: JSON.stringify({ query, variables }),
      signal: ac.signal,
    })
    status = res.status
    text = await res.text()
  } catch {
    return { ok: false, error: 'no_answer', retryable: true }
  } finally {
    clearTimeout(timer)
  }
  if (status === 401) return { ok: false, error: 'unauthorized', retryable: false, unauthorized: true }
  if (status === 403) return { ok: false, error: 'forbidden', retryable: false }
  if (status === 429 || status >= 500) return { ok: false, error: `http_${status}`, retryable: true }
  if (status !== 200) return { ok: false, error: `http_${status}`, retryable: false }
  let body: { data?: T; errors?: Array<{ message?: string; extensions?: { code?: string } }> }
  try {
    body = JSON.parse(text)
  } catch {
    return { ok: false, error: 'bad_answer', retryable: true }
  }
  if (Array.isArray(body.errors) && body.errors.length > 0) {
    const throttled = body.errors.some((e) => e?.extensions?.code === 'THROTTLED')
    const first = body.errors[0]
    const code = first?.extensions?.code ?? 'graphql_error'
    // Shopify's own words are kept short in the listing's error (never a token).
    const msg = `${code}: ${(first?.message ?? '').slice(0, 200)}`
    return { ok: false, error: msg, retryable: throttled }
  }
  if (!body.data) return { ok: false, error: 'no_data', retryable: true }
  return { ok: true, data: body.data }
}

export type UserError = { field?: string[] | null; message: string; code?: string | null }

/** userErrors → one short line for the listing (null = none). */
export function userErrorText(errs: UserError[] | null | undefined): string | null {
  if (!errs || errs.length === 0) return null
  return errs
    .map((e) => `${e.code ? `${e.code}: ` : ''}${e.message}`)
    .join('; ')
    .slice(0, 400)
}
