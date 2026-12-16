/**
 * An order webhook in, as a flow with its outside calls passed in (tested
 * with the fake adapter; the server wiring is ingest-server.ts):
 *
 *   verifyWebhook → parseWebhook → `orderPayload` (shape + amounts checked,
 *   nothing added up) → channel_order_ingest() in the database.
 *
 * The DATABASE decides everything about the money and the pieces (rule 19):
 * whether the pieces are still for sale, the totals add up, the floor holds…
 * — and books the sale or leaves the order Needs attention. The same event
 * twice is answered from the first (channel_events is UNIQUE per channel +
 * event id), so a channel that delivers again never makes a second sale.
 */

import type { ChannelAdapter, ChannelOrderInput, WebhookInput } from './types'

/** A money amount as the database takes it: dollars, at most 4 decimals, never negative. */
const DECIMAL = /^\d{1,14}(\.\d{1,4})?$/

export function decimalOrNull(v: unknown): string | null {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null
    // A number from JSON: its shortest text form, which is what the channel sent.
    v = String(v)
  }
  if (typeof v !== 'string') return null
  const s = v.trim()
  return DECIMAL.test(s) ? s : null
}

export type OrderPayload = {
  remote_order_id: string
  number: string | null
  created_at: string | null
  currency: string
  contact: { name: string | null; email: string | null; phone: string | null }
  items_total: string
  discount: string
  shipping: string
  tax: string
  total: string
  lines: Array<{
    remote_line_id: string | null
    sku: string | null
    title: string
    quantity: number
    unit_price: string
    line_discount: string
    tax: string | null
  }>
}

export const MAX_ORDER_LINES = 200

/**
 * The order as channel_order_ingest() takes it, or why it cannot be taken.
 * Only the SHAPE is checked here (amounts are decimals, quantities whole);
 * whether they add up is the database's call (totals_mismatch).
 */
export function orderPayload(o: ChannelOrderInput): { ok: true; payload: OrderPayload } | { ok: false; error: string } {
  const id = (o.remoteOrderId ?? '').trim()
  if (!id || id.length > 255) return { ok: false, error: 'bad_order_id' }
  if (!Array.isArray(o.lines) || o.lines.length === 0) return { ok: false, error: 'no_lines' }
  if (o.lines.length > MAX_ORDER_LINES) return { ok: false, error: 'too_many_lines' }
  const money = {
    items_total: decimalOrNull(o.itemsTotal),
    discount: decimalOrNull(o.discount),
    shipping: decimalOrNull(o.shipping),
    tax: decimalOrNull(o.tax),
    total: decimalOrNull(o.total),
  }
  for (const [k, v] of Object.entries(money)) if (v === null) return { ok: false, error: `bad_amount:${k}` }
  const currency = (o.currency ?? '').trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: 'bad_currency' }

  const lines: OrderPayload['lines'] = []
  for (const [i, l] of o.lines.entries()) {
    const unit = decimalOrNull(l.unitPrice)
    const disc = l.lineDiscount === '' || l.lineDiscount == null ? '0' : decimalOrNull(l.lineDiscount)
    const tax = l.tax == null || l.tax === '' ? null : decimalOrNull(l.tax)
    if (unit === null || disc === null || (l.tax != null && l.tax !== '' && tax === null)) {
      return { ok: false, error: `bad_line:${i}` }
    }
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 10_000) return { ok: false, error: `bad_quantity:${i}` }
    lines.push({
      remote_line_id: trimOrNull(l.remoteLineId, 255),
      sku: trimOrNull(l.sku, 100),
      title: trimOrNull(l.title, 500) ?? '(no title)',
      quantity: l.quantity,
      unit_price: unit,
      line_discount: disc,
      tax,
    })
  }

  return {
    ok: true,
    payload: {
      remote_order_id: id,
      number: trimOrNull(o.number, 80),
      created_at: o.createdAt && !Number.isNaN(Date.parse(o.createdAt)) ? new Date(o.createdAt).toISOString() : null,
      currency,
      contact: {
        name: trimOrNull(o.contact?.name, 200),
        email: trimOrNull(o.contact?.email, 320)?.toLowerCase() ?? null,
        phone: trimOrNull(o.contact?.phone, 40),
      },
      items_total: money.items_total!,
      discount: money.discount!,
      shipping: money.shipping!,
      tax: money.tax!,
      total: money.total!,
      lines,
    },
  }
}

function trimOrNull(v: string | null | undefined, max: number): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s ? s.slice(0, max) : null
}

export type IngestRpcResult = {
  orderId: string | null
  status: string | null
  saleId: string | null
  reason: string | null
  duplicate: boolean
}

export type IngestOutcome =
  /** The signature did not match: nothing recorded (the channel's job to deliver a real one). */
  | { kind: 'bad_signature' }
  | { kind: 'invalid'; error: string }
  | { kind: 'ignored'; topic: string }
  | { kind: 'recorded'; result: IngestRpcResult }

export type IngestDeps = {
  adapter: ChannelAdapter
  secret: string
  rpc: (args: { eventId: string; topic: string; rawBody: string; order: OrderPayload }) => Promise<IngestRpcResult>
}

export async function ingestWebhook(input: WebhookInput, deps: IngestDeps): Promise<IngestOutcome> {
  if (!deps.secret || !deps.adapter.verifyWebhook(input, deps.secret)) return { kind: 'bad_signature' }
  const parsed = deps.adapter.parseWebhook(input)
  if (parsed.kind === 'invalid') return { kind: 'invalid', error: parsed.error }
  if (parsed.kind === 'ignore') return { kind: 'ignored', topic: parsed.topic }
  const payload = orderPayload(parsed.order)
  if (!payload.ok) return { kind: 'invalid', error: payload.error }
  const result = await deps.rpc({ eventId: parsed.eventId, topic: parsed.topic, rawBody: input.rawBody, order: payload.payload })
  return { kind: 'recorded', result }
}
