/**
 * The FAKE channel (C1): an in-memory stand-in for Shopify / WooCommerce, so
 * the whole flow — publish, "gone" after a counter sale, an order coming in —
 * is tested with no network. Never registered for a real shop
 * (registry.ts); tests construct it.
 *
 * Its webhook signature: `x-fake-signature` = base64 HMAC-SHA256 of the raw
 * body with the secret (the same shape as Shopify's). Its order body is JSON:
 *   { event_id, topic, order: ChannelOrderInput }
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import type {
  AdapterResult,
  ChannelAdapter,
  ChannelConnection,
  ChannelKind,
  ChannelOrderInput,
  ChannelProduct,
  ParsedWebhook,
  RemoteIds,
  WebhookInput,
} from './types'

export type FakeProduct = { product: ChannelProduct; quantity: number; active: boolean }

export class FakeChannelAdapter implements ChannelAdapter {
  readonly products = new Map<string, FakeProduct>()
  readonly calls: Array<{ op: 'upsert' | 'set_quantity' | 'end'; productId: string | null; quantity?: number }> = []
  /** Set to make the next calls fail (retryable = no answer; not = refused). */
  failWith: { error: string; retryable: boolean } | null = null
  private next = 1

  constructor(readonly kind: ChannelKind = 'shopify') {}

  async upsertProduct(_c: ChannelConnection, remote: RemoteIds, product: ChannelProduct, quantity: number, _lastSent: number | null = null): Promise<AdapterResult<RemoteIds>> {
    this.calls.push({ op: 'upsert', productId: remote.productId, quantity })
    if (this.failWith) return { ok: false, ...this.failWith }
    const id = remote.productId ?? `fp_${this.next++}`
    this.products.set(id, { product, quantity, active: true })
    return { ok: true, value: { productId: id, variantId: `${id}_v`, inventoryItemId: `${id}_i` } }
  }

  async setQuantity(_c: ChannelConnection, remote: RemoteIds, quantity: number, _lastSent: number | null = null): Promise<AdapterResult<void>> {
    this.calls.push({ op: 'set_quantity', productId: remote.productId, quantity })
    if (this.failWith) return { ok: false, ...this.failWith }
    const p = remote.productId ? this.products.get(remote.productId) : undefined
    if (!p) return { ok: false, error: 'not_found', retryable: false }
    p.quantity = quantity
    return { ok: true, value: undefined }
  }

  async endListing(_c: ChannelConnection, remote: RemoteIds): Promise<AdapterResult<void>> {
    this.calls.push({ op: 'end', productId: remote.productId })
    if (this.failWith) return { ok: false, ...this.failWith }
    const p = remote.productId ? this.products.get(remote.productId) : undefined
    if (p) {
      p.active = false
      p.quantity = 0
    }
    return { ok: true, value: undefined }
  }

  verifyWebhook(input: WebhookInput, secret: string): boolean {
    const got = input.headers['x-fake-signature'] ?? ''
    const want = fakeSignature(input.rawBody, secret)
    const a = Buffer.from(got)
    const b = Buffer.from(want)
    return a.length === b.length && timingSafeEqual(a, b)
  }

  parseWebhook(input: WebhookInput): ParsedWebhook {
    let body: unknown
    try {
      body = JSON.parse(input.rawBody)
    } catch {
      return { kind: 'invalid', error: 'not_json' }
    }
    const b = body as { event_id?: unknown; topic?: unknown; order?: unknown }
    const eventId = typeof b.event_id === 'string' && b.event_id ? b.event_id : null
    const topic = typeof b.topic === 'string' ? b.topic : ''
    if (topic !== 'orders/create') return { kind: 'ignore', eventId, topic }
    if (!eventId || !b.order || typeof b.order !== 'object') return { kind: 'invalid', error: 'no_order' }
    return { kind: 'order', eventId, topic, order: b.order as ChannelOrderInput }
  }
}

export function fakeSignature(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64')
}

/** A signed fake delivery (tests). */
export function fakeWebhook(args: { eventId: string; order: ChannelOrderInput; secret: string; topic?: string }): WebhookInput {
  const rawBody = JSON.stringify({ event_id: args.eventId, topic: args.topic ?? 'orders/create', order: args.order })
  return { rawBody, headers: { 'x-fake-signature': fakeSignature(rawBody, args.secret) } }
}
