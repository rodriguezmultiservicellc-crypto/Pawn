import { describe, expect, it, vi } from 'vitest'

// pickup-code.ts escapes with comms/render (server-only).
vi.mock('server-only', () => ({}))

import { PICKUP_QR_CID, pickupEmailBlock, pickupQrUrl } from './pickup-code'

describe('pickupQrUrl', () => {
  it("is the order's staff page, nothing about the customer", () => {
    const url = pickupQrUrl('https://app.soljewelrysuite.com/', '3f2a9c1e-7b4d-4e8f-9a01-23456789abcd')
    expect(url).toBe('https://app.soljewelrysuite.com/pos/online-orders/3f2a9c1e-7b4d-4e8f-9a01-23456789abcd')
  })
})

describe('pickupEmailBlock', () => {
  it('English: the inline QR, the counter line, the order number and the photo ID reminder', () => {
    const b = pickupEmailBlock({ language: 'en', orderNumber: 'WO-000003', withImage: true })
    expect(b.html).toContain(`src="cid:${PICKUP_QR_CID}"`)
    expect(b.html).not.toContain('data:')
    expect(b.html).toContain('Show this code at the counter')
    expect(b.html).toContain('Order WO-000003')
    expect(b.html).toContain('Bring a photo ID — we need to see it to hand over your order.')
    expect(b.text).toBe('Show this code at the counter: Order WO-000003\nBring a photo ID — we need to see it to hand over your order.')
  })

  it('Spanish', () => {
    const b = pickupEmailBlock({ language: 'es', orderNumber: 'WO-000003', withImage: true })
    expect(b.html).toContain('Muestre este código en el mostrador')
    expect(b.html).toContain('Pedido WO-000003')
    expect(b.html).toContain('Traiga una identificación con foto: la necesitamos para entregarle su pedido.')
  })

  it('without the image (the QR could not be made) the words still go', () => {
    const b = pickupEmailBlock({ language: 'en', orderNumber: 'WO-000003', withImage: false })
    expect(b.html).not.toContain('<img')
    expect(b.html).toContain('Order WO-000003')
    expect(b.html).toContain('photo ID')
  })

  it('escapes the order number', () => {
    expect(pickupEmailBlock({ language: 'en', orderNumber: '<b>', withImage: true }).html).not.toContain('<b>')
  })
})
