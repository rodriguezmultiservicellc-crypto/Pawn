import { describe, expect, it, vi } from 'vitest'

// pickup-code.ts escapes with comms/render (server-only).
vi.mock('server-only', () => ({}))

import { parseScan } from './scan'
import { pickupQrUrl } from '@/lib/store/pickup-code'

const ID = '3f2a9c1e-7b4d-4e8f-9a01-23456789abcd'

describe('parseScan — online order pickup codes', () => {
  it('reads the pickup QR address the email carries (any host)', () => {
    expect(parseScan(pickupQrUrl('https://app.soljewelrysuite.com', ID))).toEqual({
      kind: 'online_order',
      orderId: ID,
      orderNumber: null,
    })
    expect(parseScan(`https://pawn-three.vercel.app/pos/online-orders/${ID}`)).toMatchObject({ kind: 'online_order', orderId: ID })
    expect(parseScan(`http://localhost:3060/pos/online-orders/${ID}`)).toMatchObject({ kind: 'online_order', orderId: ID })
  })

  it('takes the path alone, a trailing slash, a query, upper case and the Enter a scanner adds', () => {
    expect(parseScan(`/pos/online-orders/${ID}`)).toMatchObject({ kind: 'online_order', orderId: ID })
    expect(parseScan(`https://app.example.com/pos/online-orders/${ID}/\r\n`)).toMatchObject({ kind: 'online_order', orderId: ID })
    expect(parseScan(`https://app.example.com/pos/online-orders/${ID}?x=1`)).toMatchObject({ kind: 'online_order', orderId: ID })
    expect(parseScan(`HTTPS://APP.EXAMPLE.COM/POS/ONLINE-ORDERS/${ID.toUpperCase()}`)).toMatchObject({
      kind: 'online_order',
      orderId: ID,
    })
  })

  it('reads a WO- order number, typed or scanned', () => {
    expect(parseScan('WO-000003')).toEqual({ kind: 'online_order', orderId: null, orderNumber: 'WO-000003' })
    expect(parseScan(' wo-000123\n')).toEqual({ kind: 'online_order', orderId: null, orderNumber: 'WO-000123' })
  })

  it('anything else is not an order', () => {
    expect(parseScan(`https://app.example.com/pos/online-orders/not-an-id`).kind).not.toBe('online_order')
    expect(parseScan(`https://app.example.com/pos/sales/${ID}`).kind).not.toBe('online_order')
    expect(parseScan('WO-').kind).not.toBe('online_order')
    expect(parseScan('WO-12A').kind).not.toBe('online_order')
    // The other codes keep their meaning.
    expect(parseScan('PT-000123').kind).toBe('pawn')
    expect(parseScan('RT-000003').kind).toBe('repair')
    expect(parseScan('000123').kind).toBe('inventory')
  })
})
