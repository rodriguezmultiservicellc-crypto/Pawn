import 'server-only'

/**
 * Every /api/storefront/v1 route is `storefrontRoute(bucket, handler)`:
 * a request id, the token check + rate limit, then the handler with the
 * shop (tenantId) and site the token belongs to. Anything thrown becomes
 * 500 generic with the request id in the server log — never a database or
 * Stripe message on the wire, never the token or the request body in the
 * log. No CORS header is ever sent (server to server).
 */

import { randomUUID } from 'node:crypto'
import { authenticateStorefront, type StorefrontAuth } from './auth-server'
import { sfError } from './errors'
import { STOREFRONT_BODY_MAX } from './validation'

export type StorefrontCtx = StorefrontAuth & { requestId: string }

export { STOREFRONT_BODY_MAX }

export function storefrontRoute<P extends Record<string, string> = Record<string, string>>(
  bucket: 'read' | 'write',
  handler: (req: Request, ctx: StorefrontCtx, params: P) => Promise<Response>,
) {
  return async function route(req: Request, props: { params: Promise<P> }): Promise<Response> {
    const requestId = randomUUID()
    try {
      const auth = await authenticateStorefront(req.headers.get('authorization'), bucket)
      if (auth.kind === 'unauthorized') return sfError('unauthorized', requestId)
      if (auth.kind === 'suspended') return sfError('site_suspended', requestId)
      if (auth.kind === 'not_approved') return sfError('site_not_approved', requestId)
      if (auth.kind === 'site_deleted') return sfError('site_deleted', requestId)
      if (auth.kind === 'rate_limited') {
        return sfError('rate_limited', requestId, undefined, { 'Retry-After': String(auth.retryAfter) })
      }
      return await handler(req, { ...auth.auth, requestId }, await props.params)
    } catch (err) {
      console.error('[storefront]', requestId, err instanceof Error ? err.message : 'non-error thrown')
      return sfError('generic', requestId)
    }
  }
}

/** The JSON body, or undefined when it is missing, over 20 kB, or not JSON. */
export async function readJson(req: Request): Promise<unknown | undefined> {
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (declared > STOREFRONT_BODY_MAX) return undefined
  const text = await req.text()
  if (!text || text.length > STOREFRONT_BODY_MAX) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
