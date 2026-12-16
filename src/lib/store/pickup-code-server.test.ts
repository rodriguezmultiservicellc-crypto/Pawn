import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { pickupQrAttachment } from './pickup-code-server'
import { PICKUP_QR_CID } from './pickup-code'

describe('pickupQrAttachment', () => {
  it('is an inline PNG with the Content-ID the email block points at', async () => {
    const a = await pickupQrAttachment('https://app.soljewelrysuite.com/pos/online-orders/3f2a9c1e-7b4d-4e8f-9a01-23456789abcd')
    expect(a).not.toBeNull()
    expect(a!.contentType).toBe('image/png')
    expect(a!.contentId).toBe(PICKUP_QR_CID)
    const bytes = Buffer.from(a!.content, 'base64')
    // PNG signature
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })
})
