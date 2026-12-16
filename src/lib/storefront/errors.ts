/**
 * The Storefront API's error codes and HTTP statuses (contract section 5),
 * and its JSON answers. Pure.
 *
 * `message` is English for the WEBSITE's logs — never shown to a person in
 * Sol, so it is not in the dictionary. Never put a database or Stripe error
 * text in it.
 */

import type { OrderError } from '@/lib/store/orders-errors'

export const STOREFRONT_ERRORS = {
  bad_webhook_url: 400,
  unauthorized: 401,
  catalog_off: 403,
  site_suspended: 403,
  site_not_approved: 403,
  wishlist_off: 403,
  checkout_off: 403,
  fulfillment_off: 403,
  zelle_off: 403,
  not_found: 404,
  item_unavailable: 409,
  too_many_pending: 409,
  idempotency_conflict: 409,
  idempotency_in_progress: 409,
  not_pending: 409,
  site_deleted: 410,
  invalid: 422,
  too_many_items: 422,
  order_over_limit: 422,
  cannot_checkout: 422,
  bad_return_url: 422,
  bad_site: 422,
  rate_limited: 429,
  generic: 500,
  stripe_not_connected: 503,
  sandbox_card_off: 503,
} as const

export type StorefrontErrorCode = keyof typeof STOREFRONT_ERRORS

const MESSAGES: Record<StorefrontErrorCode, string> = {
  bad_webhook_url: 'url must be https on a public DNS name: no IP address, port, user info, fragment, localhost or Sol address; at most 500 characters.',
  unauthorized: 'Missing, wrong or revoked token.',
  catalog_off: "The shop's public catalog is off.",
  site_suspended: "This website is turned off: the shop's Sol subscription has ended.",
  site_not_approved: 'This website is not approved by Sol to go live (waiting, declined or withdrawn). The shop owner asks Sol on Settings > Online store > Websites.',
  checkout_off: 'The shop does not take online orders right now.',
  wishlist_off: 'The shop does not keep website wishes (its Sales CRM is off). Hide the heart: GET /shop.wishlist is false.',
  fulfillment_off: 'The shop does not offer that delivery.',
  zelle_off: 'The shop does not take Zelle.',
  not_found: 'Not found in this shop.',
  item_unavailable: 'A piece is no longer available.',
  too_many_pending: 'Too many unpaid orders for this shopper.',
  idempotency_conflict: 'This Idempotency-Key was used with a different body.',
  idempotency_in_progress: 'A request with this Idempotency-Key is still running. Retry after Retry-After seconds.',
  not_pending: 'The order is not waiting for payment.',
  site_deleted: 'This website was deleted in Sol. This is final: take the store down and stop calling.',
  invalid: 'The request is not in the expected shape.',
  too_many_items: 'An order takes 1 to 10 pieces.',
  order_over_limit: "The total is over the shop's online order limit.",
  cannot_checkout: 'This shopper cannot check out online. Ask them to call the store.',
  bad_return_url: 'return_url must be https on a registered host and contain {token} once.',
  bad_site:
    "hosts: 1 to 5 public DNS names, never Sol's own; order_page: https on one of those hosts with {token} once; product_page: null, or https on one of those hosts with {sku} once. No port, user info or #, at most 300 characters. `field` names the one refused.",
  rate_limited: 'Too many requests. Retry after Retry-After seconds.',
  generic: 'Something went wrong. Retry a read; retry a checkout only with the same Idempotency-Key.',
  stripe_not_connected: 'The shop cannot take a card payment right now.',
  sandbox_card_off: 'Card checkout is not set up in the sandbox right now (Sol has no Stripe test key configured). Test with payment "zelle", or try again later.',
}

export function errorBody(code: StorefrontErrorCode, extra?: { field?: string; skus?: string[] }) {
  return {
    error: code,
    message: MESSAGES[code],
    ...(extra?.field !== undefined ? { field: extra.field } : {}),
    ...(extra?.skus !== undefined ? { skus: extra.skus } : {}),
  }
}

/**
 * Sol's checkout refusals have the same names on the API. This compiles only
 * while every `OrderError` is also a `StorefrontErrorCode`: a new refusal in
 * orders-errors.ts fails the type check here until it gets a status.
 */
export function fromOrderError(e: OrderError | 'zelle_off'): StorefrontErrorCode {
  return e
}

export function sfJson(
  body: unknown,
  init: { requestId: string; status?: number; headers?: Record<string, string> },
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Request-Id': init.requestId,
      ...(init.headers ?? {}),
    },
  })
}

export function sfError(
  code: StorefrontErrorCode,
  requestId: string,
  extra?: { field?: string; skus?: string[] },
  headers?: Record<string, string>,
): Response {
  return sfJson(errorBody(code, extra), { requestId, status: STOREFRONT_ERRORS[code], headers })
}
