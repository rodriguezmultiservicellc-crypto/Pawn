import { describe, expect, it } from 'vitest'
import { FakeChannelAdapter, fakeWebhook } from './fake-adapter'
import { decimalOrNull, ingestWebhook, orderPayload, type IngestDeps, type IngestRpcResult, type OrderPayload } from './ingest'
import type { ChannelOrderInput } from './types'

const SECRET = 'whsec_test'

const ORDER: ChannelOrderInput = {
  remoteOrderId: '5550001',
  number: '#1001',
  createdAt: '2026-12-16T15:04:05Z',
  currency: 'usd',
  contact: { name: 'Ana Pérez', email: 'Ana@Example.com', phone: '(813) 555-0100' },
  itemsTotal: '100.00',
  discount: '5.00',
  shipping: '10.00',
  tax: '7.35',
  total: '112.35',
  lines: [
    { remoteLineId: 'L1', sku: 'PND-AU-003388', title: '14K pendant', quantity: 1, unitPrice: '100.00', lineDiscount: '0', tax: '7.35' },
  ],
}

/**
 * A stand-in for channel_order_ingest(): one sale per order, the same event
 * twice answered from the first — the database's own behavior is proven by
 * the 0275 dry run (booked, sold piece → Needs attention, one sale).
 */
function fakeDb(available: Set<string>) {
  const events = new Map<string, IngestRpcResult>()
  const orders = new Map<string, IngestRpcResult>()
  const sales: OrderPayload[] = []
  const rpc: IngestDeps['rpc'] = async ({ eventId, order }) => {
    const seen = events.get(eventId)
    if (seen) return { ...seen, duplicate: true }
    const known = orders.get(order.remote_order_id)
    if (known) {
      events.set(eventId, known)
      return { ...known, duplicate: true }
    }
    const ok = order.lines.every((l) => l.sku && available.has(l.sku))
    const r: IngestRpcResult = ok
      ? { orderId: `o${orders.size + 1}`, status: 'sale_created', saleId: `s${sales.length + 1}`, reason: null, duplicate: false }
      : { orderId: `o${orders.size + 1}`, status: 'needs_attention', saleId: null, reason: 'not_available', duplicate: false }
    if (ok) {
      sales.push(order)
      for (const l of order.lines) available.delete(l.sku!)
    }
    orders.set(order.remote_order_id, r)
    events.set(eventId, r)
    return r
  }
  return { rpc, sales }
}

describe('decimalOrNull', () => {
  it('takes dollars with up to 4 decimals, never a negative or junk', () => {
    expect(decimalOrNull('12.50')).toBe('12.50')
    expect(decimalOrNull(' 7 ')).toBe('7')
    expect(decimalOrNull(12.5)).toBe('12.5')
    expect(decimalOrNull('-1')).toBeNull()
    expect(decimalOrNull('1.23456')).toBeNull()
    expect(decimalOrNull('1e3')).toBeNull()
    expect(decimalOrNull(null)).toBeNull()
  })
})

describe('orderPayload', () => {
  it('keeps the channel numbers as they came (nothing added up here)', () => {
    const r = orderPayload(ORDER)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.payload).toMatchObject({
      remote_order_id: '5550001',
      currency: 'USD',
      items_total: '100.00',
      discount: '5.00',
      shipping: '10.00',
      tax: '7.35',
      total: '112.35',
      contact: { email: 'ana@example.com' },
    })
    expect(r.payload.lines[0]).toEqual({
      remote_line_id: 'L1',
      sku: 'PND-AU-003388',
      title: '14K pendant',
      quantity: 1,
      unit_price: '100.00',
      line_discount: '0',
      tax: '7.35',
    })
  })
  it('refuses a bad amount, quantity or empty order', () => {
    expect(orderPayload({ ...ORDER, total: '-3' })).toEqual({ ok: false, error: 'bad_amount:total' })
    expect(orderPayload({ ...ORDER, lines: [] })).toEqual({ ok: false, error: 'no_lines' })
    expect(orderPayload({ ...ORDER, lines: [{ ...ORDER.lines[0], quantity: 1.5 }] })).toEqual({ ok: false, error: 'bad_quantity:0' })
    expect(orderPayload({ ...ORDER, currency: 'dollars' })).toEqual({ ok: false, error: 'bad_currency' })
  })
})

describe('ingestWebhook with the fake channel', () => {
  it('an order for an available piece becomes a sale with the tax, shipping and discount the channel reported', async () => {
    const db = fakeDb(new Set(['PND-AU-003388']))
    const out = await ingestWebhook(fakeWebhook({ eventId: 'e1', order: ORDER, secret: SECRET }), {
      adapter: new FakeChannelAdapter(),
      secret: SECRET,
      rpc: db.rpc,
    })
    expect(out).toEqual({ kind: 'recorded', result: { orderId: 'o1', status: 'sale_created', saleId: 's1', reason: null, duplicate: false } })
    expect(db.sales).toHaveLength(1)
    expect(db.sales[0]).toMatchObject({ tax: '7.35', shipping: '10.00', discount: '5.00', total: '112.35' })
  })

  it('an order for a piece sold here: Needs attention, no sale', async () => {
    const db = fakeDb(new Set())
    const out = await ingestWebhook(fakeWebhook({ eventId: 'e1', order: ORDER, secret: SECRET }), {
      adapter: new FakeChannelAdapter(),
      secret: SECRET,
      rpc: db.rpc,
    })
    expect(out).toMatchObject({ kind: 'recorded', result: { status: 'needs_attention', reason: 'not_available', saleId: null } })
    expect(db.sales).toHaveLength(0)
  })

  it('the same webhook twice makes one sale', async () => {
    const db = fakeDb(new Set(['PND-AU-003388']))
    const deps = { adapter: new FakeChannelAdapter(), secret: SECRET, rpc: db.rpc }
    const hook = fakeWebhook({ eventId: 'e1', order: ORDER, secret: SECRET })
    const first = await ingestWebhook(hook, deps)
    const again = await ingestWebhook(hook, deps)
    const other = await ingestWebhook(fakeWebhook({ eventId: 'e2', order: ORDER, secret: SECRET }), deps)
    expect(db.sales).toHaveLength(1)
    expect(first).toMatchObject({ result: { duplicate: false, saleId: 's1' } })
    expect(again).toMatchObject({ result: { duplicate: true, saleId: 's1' } })
    expect(other).toMatchObject({ result: { duplicate: true, saleId: 's1' } })
  })

  it('a wrong signature records nothing', async () => {
    const db = fakeDb(new Set(['PND-AU-003388']))
    const hook = fakeWebhook({ eventId: 'e1', order: ORDER, secret: 'someone-else' })
    const out = await ingestWebhook(hook, { adapter: new FakeChannelAdapter(), secret: SECRET, rpc: db.rpc })
    expect(out).toEqual({ kind: 'bad_signature' })
    expect(db.sales).toHaveLength(0)
  })

  it('a topic Sol does not book is ignored; a broken order is invalid', async () => {
    const db = fakeDb(new Set(['PND-AU-003388']))
    const deps = { adapter: new FakeChannelAdapter(), secret: SECRET, rpc: db.rpc }
    expect(await ingestWebhook(fakeWebhook({ eventId: 'e1', order: ORDER, secret: SECRET, topic: 'products/update' }), deps)).toEqual({
      kind: 'ignored',
      topic: 'products/update',
    })
    expect(await ingestWebhook(fakeWebhook({ eventId: 'e2', order: { ...ORDER, total: 'x' }, secret: SECRET }), deps)).toEqual({
      kind: 'invalid',
      error: 'bad_amount:total',
    })
    expect(db.sales).toHaveLength(0)
  })
})
